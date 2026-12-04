"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.processBookingHoldExpirationsBatch = processBookingHoldExpirationsBatch;
exports.runBookingHoldExpirationJob = runBookingHoldExpirationJob;
exports.startBookingHoldCron = startBookingHoldCron;
exports.stopBookingHoldCron = stopBookingHoldCron;
const node_cron_1 = __importDefault(require("node-cron"));
const prisma_1 = __importDefault(require("../../src/shared/database/prisma"));
const prisma_booking_hold_repository_1 = require("./infrastructure/prisma/prisma-booking-hold-repository");
const prisma_booking_hold_slot_lock_1 = require("./infrastructure/prisma/prisma-booking-hold-slot-lock");
const prisma_payment_unit_of_work_1 = require("./infrastructure/prisma/prisma-payment-unit-of-work");
const expire_booking_hold_use_case_1 = require("./application/use-cases/expire-booking-hold.use-case");
const consume_booking_hold_use_case_1 = require("./application/use-cases/consume-booking-hold.use-case");
const prisma_booking_hold_appointment_creator_1 = require("./infrastructure/prisma/prisma-booking-hold-appointment-creator");
const prisma_guest_retention_registrar_1 = require("./infrastructure/prisma/prisma-guest-retention-registrar");
const mercado_pago_payment_provider_adapter_1 = require("./infrastructure/providers/mercado-pago-payment-provider.adapter");
const safe_operational_error_code_1 = require("@/shared/observability/safe-operational-error-code");
const background_workers_enabled_1 = require("@/shared/observability/background-workers-enabled");
const prisma_transaction_context_1 = require("../../src/shared/database/prisma-transaction-context");
let isCronRunning = false;
let cronTask = null;
/**
 * Procesa un lote de expiraciones y conciliaciones de BookingHold bajo bloqueo pesimista.
 * Cumple D-PAY-2: consulta el estado real en el proveedor antes de liberar un hold y,
 * si el pago aparece APPROVED dentro de ventana, ejecuta ConsumeBookingHoldUseCase bajo lock.
 */
async function processBookingHoldExpirationsBatch(batchSize = 50, client = prisma_1.default, now = new Date(), providerPort = new mercado_pago_payment_provider_adapter_1.MercadoPagoPaymentProviderAdapter()) {
    const repository = new prisma_booking_hold_repository_1.PrismaBookingHoldRepository();
    const slotLock = new prisma_booking_hold_slot_lock_1.PrismaBookingHoldSlotLock();
    const uow = new prisma_payment_unit_of_work_1.PrismaPaymentUnitOfWork(client);
    const guestRetentionRegistrar = new prisma_guest_retention_registrar_1.PrismaGuestRetentionRegistrar();
    const appointmentCreator = new prisma_booking_hold_appointment_creator_1.PrismaBookingHoldAppointmentCreator(guestRetentionRegistrar);
    const expireUseCase = new expire_booking_hold_use_case_1.ExpireBookingHoldUseCase(slotLock, repository, uow);
    const consumeUseCase = new consume_booking_hold_use_case_1.ConsumeBookingHoldUseCase(slotLock, repository, uow, appointmentCreator);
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
            let providerStatus;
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
                    const snapshot = await providerPort.getPayment(attempt.providerPaymentId, candidate.collectionAccountId, {
                        payeeScope: candidate.payeeScope,
                        payeeId: candidate.payeeId,
                    });
                    if (snapshot.status === "APPROVED") {
                        const expectedAmount = attempt.paymentIntent.amount.toFixed(2);
                        const expectedCurrency = attempt.paymentIntent.currency;
                        const holdExpectedAmount = candidate.servicePriceSnapshot.toFixed(2);
                        const holdExpectedCurrency = candidate.serviceCurrencySnapshot;
                        const isValidMerchant = snapshot.merchantId.length > 0 &&
                            snapshot.merchantId === candidate.collectionAccountId;
                        const isValidReference = snapshot.externalReference.length > 0 &&
                            (snapshot.externalReference === attempt.paymentIntentId ||
                                snapshot.externalReference === candidate.id);
                        const isValidAmount = snapshot.amount === expectedAmount && snapshot.amount === holdExpectedAmount;
                        const isValidCurrency = snapshot.currency === expectedCurrency &&
                            snapshot.currency === holdExpectedCurrency;
                        if (!snapshot.approvedAt ||
                            !isValidMerchant ||
                            !isValidReference ||
                            !isValidAmount ||
                            !isValidCurrency) {
                            console.warn(`[BookingHold Worker] Discrepancia en pago APPROVED para hold #${candidate.id}: ` +
                                `merchant=${snapshot.merchantId} (esp ${candidate.collectionAccountId}), ` +
                                `ref=${snapshot.externalReference}, amount=${snapshot.amount} (esp ${expectedAmount}), ` +
                                `currency=${snapshot.currency} (esp ${expectedCurrency}). Escalando a RECONCILIATION_REQUIRED.`);
                            await client.paymentIntent.update({
                                where: { id: attempt.paymentIntentId },
                                data: { eligibilityStatus: "RECONCILIATION_REQUIRED" },
                            });
                            providerStatus = "OUTCOME_UNKNOWN";
                        }
                        else {
                            // Consumir el hold, crear la Appointment y actualizar pago/intent en una sola transacción atómica
                            const consumeResult = await consumeUseCase.execute({
                                holdId: candidate.id,
                                approvedAt: snapshot.approvedAt,
                                now,
                                commandId: `cron-consume-${candidate.id}-${now.getTime()}`,
                                reasonCode: "CRON_PROVIDER_APPROVED_RECONCILE",
                                onConsumed: async (tx, appointmentId) => {
                                    const txClient = (0, prisma_transaction_context_1.extractPrismaClientFromContext)(tx);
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
                    }
                    else {
                        const statusMap = {
                            PENDING: "PENDING",
                            REJECTED: "REJECTED",
                            CANCELLED: "CANCELLED",
                            IN_MEDIATION: "OUTCOME_UNKNOWN",
                        };
                        providerStatus = statusMap[snapshot.status] ?? "OUTCOME_UNKNOWN";
                    }
                }
                catch (providerErr) {
                    console.warn(`[BookingHold Worker] Error consultando proveedor para hold #${candidate.id}; se tratará como OUTCOME_UNKNOWN.`, providerErr);
                    providerStatus = "OUTCOME_UNKNOWN";
                }
            }
            else if (attempt?.status) {
                providerStatus = attempt.status;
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
            }
            else if (result.status === "EXPIRY_PENDING") {
                movedToGrace++;
            }
        }
        catch (err) {
            console.error("[BookingHold Worker] hold expiration failed", {
                code: (0, safe_operational_error_code_1.safeOperationalErrorCode)(err, "UNKNOWN_HOLD_EXPIRATION_ERROR"),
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
async function runBookingHoldExpirationJob(client = prisma_1.default, providerPort = new mercado_pago_payment_provider_adapter_1.MercadoPagoPaymentProviderAdapter()) {
    if (isCronRunning) {
        console.warn("[BookingHold Worker] Tarea omitida: ejecución previa aún en curso.");
        return null;
    }
    isCronRunning = true;
    try {
        const result = await processBookingHoldExpirationsBatch(50, client, new Date(), providerPort);
        if (result.processed > 0) {
            console.log(`[BookingHold Worker] Lote procesado con éxito. Total: ${result.processed}, Consumidos: ${result.consumed}, Pasados a gracia: ${result.movedToGrace}, Liberados a EXPIRED: ${result.released}.`);
        }
        return result;
    }
    catch (err) {
        console.error("[BookingHold Worker] scheduled batch failed", {
            code: (0, safe_operational_error_code_1.safeOperationalErrorCode)(err, "UNKNOWN_HOLD_EXPIRATION_ERROR"),
        });
        return null;
    }
    finally {
        isCronRunning = false;
    }
}
/**
 * Inicia el cron programado para ejecutarse cada minuto.
 */
function startBookingHoldCron(client = prisma_1.default, providerPort = new mercado_pago_payment_provider_adapter_1.MercadoPagoPaymentProviderAdapter()) {
    if (!(0, background_workers_enabled_1.backgroundWorkersEnabled)())
        return null;
    if (cronTask)
        return cronTask;
    cronTask = node_cron_1.default.schedule("* * * * *", async () => {
        await runBookingHoldExpirationJob(client, providerPort);
    });
    return cronTask;
}
/**
 * Detiene el cron si está activo (útil para pruebas y graceful shutdown).
 */
function stopBookingHoldCron() {
    if (cronTask) {
        cronTask.stop();
        cronTask = null;
    }
}
