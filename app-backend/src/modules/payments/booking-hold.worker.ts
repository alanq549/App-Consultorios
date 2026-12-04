import cron, { ScheduledTask } from "node-cron";
import { PrismaClient } from "@prisma/client";
import prisma from "@/shared/database/prisma";
import { PrismaBookingHoldRepository } from "./infrastructure/prisma/prisma-booking-hold-repository";
import { PrismaBookingHoldSlotLock } from "./infrastructure/prisma/prisma-booking-hold-slot-lock";
import { PrismaPaymentUnitOfWork } from "./infrastructure/prisma/prisma-payment-unit-of-work";
import { ExpireBookingHoldUseCase } from "./application/use-cases/expire-booking-hold.use-case";
import { ConsumeBookingHoldUseCase } from "./application/use-cases/consume-booking-hold.use-case";
import { PrismaBookingHoldAppointmentCreator } from "./infrastructure/prisma/prisma-booking-hold-appointment-creator";
import { PrismaGuestRetentionRegistrar } from "./infrastructure/prisma/prisma-guest-retention-registrar";
import { MercadoPagoPaymentProviderAdapter } from "./infrastructure/providers/mercado-pago-payment-provider.adapter";
import { safeOperationalErrorCode } from "@/shared/observability/safe-operational-error-code";
import { backgroundWorkersEnabled } from "@/shared/observability/background-workers-enabled";
import { extractPrismaClientFromContext } from "@/shared/database/prisma-transaction-context";
import type { PaymentProviderPort } from "./application/ports/payment-provider.port";
import type { PaymentAttemptStatus } from "./domain/payment-types";

export interface ProcessBookingHoldExpirationsResult {
  processed: number;
  released: number;
  movedToGrace: number;
  consumed: number;
}

let isCronRunning = false;
let cronTask: ScheduledTask | null = null;

/**
 * Procesa un lote de expiraciones y conciliaciones de BookingHold bajo bloqueo pesimista.
 * Cumple D-PAY-2: consulta el estado real en el proveedor antes de liberar un hold y,
 * si el pago aparece APPROVED dentro de ventana, ejecuta ConsumeBookingHoldUseCase bajo lock.
 */
export async function processBookingHoldExpirationsBatch(
  batchSize = 50,
  client: PrismaClient = prisma,
  now = new Date(),
  providerPort: PaymentProviderPort = new MercadoPagoPaymentProviderAdapter(),
): Promise<ProcessBookingHoldExpirationsResult> {
  const repository = new PrismaBookingHoldRepository();
  const slotLock = new PrismaBookingHoldSlotLock();
  const uow = new PrismaPaymentUnitOfWork(client);
  const guestRetentionRegistrar = new PrismaGuestRetentionRegistrar();
  const appointmentCreator = new PrismaBookingHoldAppointmentCreator(guestRetentionRegistrar);
  const expireUseCase = new ExpireBookingHoldUseCase(slotLock, repository, uow);
  const consumeUseCase = new ConsumeBookingHoldUseCase(
    slotLock,
    repository,
    uow,
    appointmentCreator,
  );

  // Consulta observable de candidatos con vencimiento cumplido
  const candidates = await client.bookingHold.findMany({
    where: {
      OR: [
        {
          status: "HELD",
          heldExpiresAt: { lte: now },
        },
        {
          status: "EXPIRY_PENDING",
          expiryPendingUntil: { lte: now },
        },
      ],
    },
    take: batchSize,
    orderBy: { createdAt: "asc" },
  });

  let released = 0;
  let movedToGrace = 0;
  let consumed = 0;

  for (const candidate of candidates) {
    try {
      let providerStatus: PaymentAttemptStatus | undefined;

      // D-PAY-2: consultar el último PaymentAttempt asociado al BookingHold
      const attempt = await client.paymentAttempt.findFirst({
        where: {
          paymentIntent: {
            bookingHoldId: candidate.id,
          },
          status: { in: ["PENDING", "OUTCOME_UNKNOWN", "APPROVED", "REJECTED", "CANCELLED"] },
        },
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          paymentIntentId: true,
          providerPaymentId: true,
          status: true,
          approvedAt: true,
          paymentIntent: {
            select: {
              id: true,
              amount: true,
              currency: true,
            },
          },
        },
      });

      if (attempt?.providerPaymentId && candidate.collectionAccountId) {
        try {
          const snapshot = await providerPort.getPayment(
            attempt.providerPaymentId,
            candidate.collectionAccountId,
            {
              payeeScope: candidate.payeeScope,
              payeeId: candidate.payeeId,
            },
          );

          if (snapshot.status === "APPROVED") {
            const expectedAmount = attempt.paymentIntent.amount.toFixed(2);
            const expectedCurrency = attempt.paymentIntent.currency;
            const holdExpectedAmount = candidate.servicePriceSnapshot.toFixed(2);
            const holdExpectedCurrency = candidate.serviceCurrencySnapshot;

            const isValidMerchant =
              snapshot.merchantId.length > 0 &&
              snapshot.merchantId === candidate.collectionAccountId;
            const isValidReference =
              snapshot.externalReference.length > 0 &&
              (snapshot.externalReference === attempt.paymentIntentId ||
                snapshot.externalReference === candidate.id);
            const isValidAmount =
              snapshot.amount === expectedAmount && snapshot.amount === holdExpectedAmount;
            const isValidCurrency =
              snapshot.currency === expectedCurrency &&
              snapshot.currency === holdExpectedCurrency;

            if (
              !snapshot.approvedAt ||
              !isValidMerchant ||
              !isValidReference ||
              !isValidAmount ||
              !isValidCurrency
            ) {
              console.warn(
                `[BookingHold Worker] Discrepancia en pago APPROVED para hold #${candidate.id}: ` +
                  `merchant=${snapshot.merchantId} (esp ${candidate.collectionAccountId}), ` +
                  `ref=${snapshot.externalReference}, amount=${snapshot.amount} (esp ${expectedAmount}), ` +
                  `currency=${snapshot.currency} (esp ${expectedCurrency}). Escalando a RECONCILIATION_REQUIRED.`,
              );
              await client.paymentIntent.update({
                where: { id: attempt.paymentIntentId },
                data: { eligibilityStatus: "RECONCILIATION_REQUIRED" },
              });
              providerStatus = "OUTCOME_UNKNOWN";
            } else {
              // Consumir el hold, crear la Appointment y actualizar pago/intent en una sola transacción atómica
              const consumeResult = await consumeUseCase.execute({
                holdId: candidate.id,
                approvedAt: snapshot.approvedAt,
                now,
                commandId: `cron-consume-${candidate.id}-${now.getTime()}`,
                reasonCode: "CRON_PROVIDER_APPROVED_RECONCILE",
                onConsumed: async (tx, appointmentId) => {
                  const txClient = extractPrismaClientFromContext(tx);
                  await txClient.paymentAttempt.update({
                    where: { id: attempt.id },
                    data: { status: "APPROVED", approvedAt: snapshot.approvedAt },
                  });
                  await txClient.paymentIntent.update({
                    where: { id: attempt.paymentIntentId },
                    data: {
                      eligibilityStatus: "RESOLVED",
                      ...(appointmentId !== undefined ? { appointmentId } : {}),
                    },
                  });
                },
              });

              if (consumeResult.success) {
                consumed++;
                continue;
              }

              // Aprobación tardía o fuera de ventana: escalar a RECONCILIATION_REQUIRED
              await client.paymentIntent.update({
                where: { id: attempt.paymentIntentId },
                data: { eligibilityStatus: "RECONCILIATION_REQUIRED" },
              });
              providerStatus = "OUTCOME_UNKNOWN";
            }
          } else {
            const statusMap: Record<string, PaymentAttemptStatus> = {
              PENDING: "PENDING",
              REJECTED: "REJECTED",
              CANCELLED: "CANCELLED",
              IN_MEDIATION: "OUTCOME_UNKNOWN",
            };
            providerStatus = statusMap[snapshot.status] ?? "OUTCOME_UNKNOWN";
          }
        } catch (providerErr) {
          console.warn(
            `[BookingHold Worker] Error consultando proveedor para hold #${candidate.id}; se tratará como OUTCOME_UNKNOWN.`,
            providerErr,
          );
          providerStatus = "OUTCOME_UNKNOWN";
        }
      } else if (attempt?.status) {
        providerStatus = attempt.status as PaymentAttemptStatus;
      }

      const result = await expireUseCase.execute({
        holdId: candidate.id,
        now,
        providerStatus,
        commandId: `cron-expire-${candidate.id}-${now.getTime()}`,
        reasonCode: "CRON_EXPIRATION_BATCH",
      });

      if (result.released) {
        released++;
      } else if (result.status === "EXPIRY_PENDING") {
        movedToGrace++;
      }
    } catch (err) {
      console.error("[BookingHold Worker] hold expiration failed", {
        code: safeOperationalErrorCode(err, "UNKNOWN_HOLD_EXPIRATION_ERROR"),
      });
    }
  }

  return {
    processed: candidates.length,
    released,
    movedToGrace,
    consumed,
  };
}

/**
 * Ejecución observable del cron con guardia de concurrencia local.
 */
export async function runBookingHoldExpirationJob(
  client: PrismaClient = prisma,
  providerPort: PaymentProviderPort = new MercadoPagoPaymentProviderAdapter(),
): Promise<ProcessBookingHoldExpirationsResult | null> {
  if (isCronRunning) {
    console.warn("[BookingHold Worker] Tarea omitida: ejecución previa aún en curso.");
    return null;
  }

  isCronRunning = true;
  try {
    const result = await processBookingHoldExpirationsBatch(50, client, new Date(), providerPort);
    if (result.processed > 0) {
      console.log(
        `[BookingHold Worker] Lote procesado con éxito. Total: ${result.processed}, Consumidos: ${result.consumed}, Pasados a gracia: ${result.movedToGrace}, Liberados a EXPIRED: ${result.released}.`,
      );
    }
    return result;
  } catch (err) {
    console.error("[BookingHold Worker] scheduled batch failed", {
      code: safeOperationalErrorCode(err, "UNKNOWN_HOLD_EXPIRATION_ERROR"),
    });
    return null;
  } finally {
    isCronRunning = false;
  }
}

/**
 * Inicia el cron programado para ejecutarse cada minuto.
 */
export function startBookingHoldCron(
  client: PrismaClient = prisma,
  providerPort: PaymentProviderPort = new MercadoPagoPaymentProviderAdapter(),
): ScheduledTask | null {
  if (!backgroundWorkersEnabled()) return null;
  if (cronTask) return cronTask;

  cronTask = cron.schedule("* * * * *", async () => {
    await runBookingHoldExpirationJob(client, providerPort);
  });

  return cronTask;
}

/**
 * Detiene el cron si está activo (útil para pruebas y graceful shutdown).
 */
export function stopBookingHoldCron(): void {
  if (cronTask) {
    cronTask.stop();
    cronTask = null;
  }
}
