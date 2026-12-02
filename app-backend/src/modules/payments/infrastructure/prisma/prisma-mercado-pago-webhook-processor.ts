import type { PrismaClient } from "@prisma/client";
import prisma from "@/shared/database/prisma";
import { createPrismaTransactionContext, extractPrismaClientFromContext } from "@/shared/database/prisma-transaction-context";
import type { ConsumeBookingHoldUseCase } from "../../application/use-cases/consume-booking-hold.use-case";
import type { MercadoPagoWebhookProcessorPort } from "../../application/ports/mercado-pago-webhook-processor.port";
import type { PaymentProviderPort, ProviderPaymentSnapshot } from "../../application/ports/payment-provider.port";
import type { MercadoPagoWebhookNotification } from "../../http/mercado-pago-webhook-signature";
import type { BookingHoldSlotLockPort } from "../../application/ports/booking-hold-slot-lock.port";

const FINAL_INBOX_STATUSES = new Set(["PROCESSED", "RECONCILIATION_REQUIRED"]);

export class PrismaMercadoPagoWebhookProcessor implements MercadoPagoWebhookProcessorPort {
  constructor(
    private readonly provider: PaymentProviderPort,
    private readonly consumeHold: ConsumeBookingHoldUseCase,
    private readonly client: PrismaClient = prisma,
    private readonly slotLock?: BookingHoldSlotLockPort,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async process(notification: MercadoPagoWebhookNotification) {
    const event = await this.client.paymentWebhookInbox.upsert({
      where: {
        provider_eventId: { provider: "MERCADO_PAGO", eventId: notification.eventId },
      },
      create: {
        provider: "MERCADO_PAGO",
        eventId: notification.eventId,
        providerPaymentId: notification.paymentId,
        connectionId: notification.connectionId,
        requestId: notification.requestId,
        action: notification.action,
        payloadHash: notification.payloadHash,
        status: "RECEIVED",
      },
      update: {},
      select: { status: true },
    });

    if (FINAL_INBOX_STATUSES.has(event.status)) {
      return { duplicate: true, status: event.status as "PROCESSED" | "RECONCILIATION_REQUIRED" };
    }

    if (process.env.PAYMENTS_ENVIRONMENT !== "TEST") {
      await this.client.paymentWebhookInbox.update({
        where: {
          provider_eventId: { provider: "MERCADO_PAGO", eventId: notification.eventId },
        },
        data: { status: "RETRYABLE_ERROR", lastErrorCode: "PAYMENTS_ENVIRONMENT_INVALID" },
      });
      throw new Error("Webhook Mercado Pago requiere PAYMENTS_ENVIRONMENT=TEST.");
    }

    const environment = "TEST";
    const connection = await this.client.payeeConnection.findFirst({
      where: {
        id: notification.connectionId,
        provider: "MERCADO_PAGO",
        environment,
        status: "ACTIVE",
      },
      select: { id: true, payeeScope: true, payeeId: true, merchantId: true, environment: true },
    });

    if (!connection) {
      await this.markReconciliation(notification, "PAYEE_CONNECTION_NOT_FOUND");
      return { duplicate: false, status: "RECONCILIATION_REQUIRED" as const };
    }

    let payment: ProviderPaymentSnapshot;
    try {
      payment = await this.provider.getPayment(notification.paymentId, connection.id, {
        payeeScope: connection.payeeScope,
        payeeId: connection.payeeId,
        environment: connection.environment as "TEST" | "PRODUCTION",
      });
    } catch {
      await this.client.paymentWebhookInbox.update({
        where: {
          provider_eventId: { provider: "MERCADO_PAGO", eventId: notification.eventId },
        },
        data: { status: "RETRYABLE_ERROR", lastErrorCode: "PROVIDER_LOOKUP_FAILED" },
      });
      throw new Error("Mercado Pago no pudo verificar la notificación; solicita reintento.");
    }

    const attempt = await this.client.paymentAttempt.findFirst({
      where: {
        provider: "MERCADO_PAGO",
        externalReference: payment.externalReference,
        paymentIntent: { merchantConnectionRef: connection.id },
      },
      include: { paymentIntent: { include: { bookingHold: true } } },
    });

    if (!attempt || !attempt.paymentIntent.bookingHold) {
      await this.markReconciliation(notification, "PAYMENT_ATTEMPT_NOT_FOUND");
      return { duplicate: false, status: "RECONCILIATION_REQUIRED" as const };
    }

    const intent = attempt.paymentIntent;
    const hold = intent.bookingHold;
    if (!hold) {
      await this.markReconciliation(notification, "BOOKING_HOLD_NOT_FOUND", attempt.id, intent.id);
      return { duplicate: false, status: "RECONCILIATION_REQUIRED" as const };
    }
    const validPayment =
      payment.providerPaymentId === notification.paymentId &&
      payment.externalReference === attempt.externalReference &&
      payment.amount === intent.amount.toFixed(2) &&
      payment.currency === intent.currency &&
      payment.merchantId === connection.merchantId &&
      payment.merchantId === intent.collectionAccountId;

    if (!validPayment) {
      await this.markReconciliation(notification, "PAYMENT_SNAPSHOT_MISMATCH", attempt.id, intent.id);
      return { duplicate: false, status: "RECONCILIATION_REQUIRED" as const };
    }

    const paymentOwner = await this.client.paymentAttempt.findFirst({
      where: {
        provider: "MERCADO_PAGO",
        providerPaymentId: payment.providerPaymentId,
      },
      select: { id: true },
    });
    if (paymentOwner && paymentOwner.id !== attempt.id) {
      await this.markReconciliation(notification, "PAYMENT_ALREADY_LINKED_TO_DIFFERENT_ATTEMPT", attempt.id, intent.id);
      return { duplicate: false, status: "RECONCILIATION_REQUIRED" as const };
    }

    const samePaymentAlreadyApproved =
      attempt.status === "APPROVED" && attempt.providerPaymentId === payment.providerPaymentId;
    if (
      attempt.providerPaymentId &&
      attempt.providerPaymentId !== payment.providerPaymentId
    ) {
      await this.markReconciliation(notification, "ATTEMPT_LINKED_TO_DIFFERENT_PAYMENT", attempt.id, intent.id);
      return { duplicate: false, status: "RECONCILIATION_REQUIRED" as const };
    }
    if (intent.eligibilityStatus === "RESOLVED" && !samePaymentAlreadyApproved) {
      await this.markReconciliation(notification, "PAYMENT_INTENT_ALREADY_RESOLVED", attempt.id, intent.id);
      return { duplicate: false, status: "RECONCILIATION_REQUIRED" as const };
    }

    if (payment.status === "APPROVED") {
      if (!payment.approvedAt) {
        await this.markReconciliation(notification, "APPROVED_PAYMENT_MISSING_TIMESTAMP", attempt.id, intent.id);
        return { duplicate: false, status: "RECONCILIATION_REQUIRED" as const };
      }

      if (hold.status === "CONSUMED" && !samePaymentAlreadyApproved) {
        await this.markReconciliation(notification, "HOLD_CONSUMED_BY_DIFFERENT_ATTEMPT", attempt.id, intent.id);
        return { duplicate: false, status: "RECONCILIATION_REQUIRED" as const };
      }

      if (["REJECTED", "CANCELLED", "EXPIRED"].includes(attempt.status)) {
        await this.markReconciliation(notification, "APPROVAL_AFTER_TERMINAL_ATTEMPT", attempt.id, intent.id, payment);
        return { duplicate: false, status: "RECONCILIATION_REQUIRED" as const };
      }

      if (hold.status !== "CONSUMED") {
        const consumed = await this.consumeHold.execute({
          holdId: hold.id,
          approvedAt: payment.approvedAt,
          now: this.now(),
          commandId: `mercado-pago:${notification.eventId}`,
          reasonCode: "MERCADO_PAGO_WEBHOOK_APPROVED",
          onConsumed: async (context) => {
            const tx = extractPrismaClientFromContext(context);
            await this.markApproved(tx, notification, attempt.id, intent.id, payment);
          },
        });

        if (!consumed.success) {
          await this.markReconciliation(notification, `HOLD_CONSUMPTION_${consumed.error}`, attempt.id, intent.id, payment);
          return { duplicate: false, status: "RECONCILIATION_REQUIRED" as const };
        }
        if (consumed.idempotent) {
          const currentAttempt = await this.client.paymentAttempt.findUnique({
            where: { id: attempt.id },
            select: { status: true, providerPaymentId: true },
          });
          if (
            currentAttempt?.status !== "APPROVED" ||
            currentAttempt.providerPaymentId !== payment.providerPaymentId
          ) {
            await this.markReconciliation(notification, "HOLD_CONSUMED_BY_DIFFERENT_PAYMENT", attempt.id, intent.id, payment);
            return { duplicate: false, status: "RECONCILIATION_REQUIRED" as const };
          }
        }
      }
      if (samePaymentAlreadyApproved || hold.status === "CONSUMED") {
        await this.markProcessed(notification, attempt.id, intent.id, payment);
      }
      return { duplicate: false, status: "PROCESSED" as const };
    }

    await this.persistNonApproved(notification, attempt.id, intent.id, payment);
    return { duplicate: false, status: payment.status === "IN_MEDIATION" ? "RECONCILIATION_REQUIRED" as const : "PROCESSED" as const };
  }

  private async markApproved(
    tx: ReturnType<typeof extractPrismaClientFromContext>,
    notification: MercadoPagoWebhookNotification,
    attemptId: string,
    intentId: string,
    payment: ProviderPaymentSnapshot,
  ): Promise<void> {
    const update = await tx.paymentAttempt.updateMany({
      where: { id: attemptId, status: { in: ["CREATING", "PENDING", "OUTCOME_UNKNOWN", "APPROVED"] } },
      data: {
        status: "APPROVED",
        providerPaymentId: payment.providerPaymentId,
        approvedAt: payment.approvedAt,
        sanitizedErrorCode: null,
      },
    });
    if (update.count !== 1) throw new Error("PAYMENT_ATTEMPT_STATE_CONFLICT");
    await tx.paymentIntent.update({
      where: { id: intentId },
      data: { eligibilityStatus: "RESOLVED", version: { increment: 1 } },
    });
    await tx.paymentWebhookInbox.update({
      where: { provider_eventId: { provider: "MERCADO_PAGO", eventId: notification.eventId } },
      data: { status: "PROCESSED", processedAt: this.now(), lastErrorCode: null },
    });
  }

  private async markProcessed(
    notification: MercadoPagoWebhookNotification,
    attemptId: string,
    intentId: string,
    payment: ProviderPaymentSnapshot,
  ): Promise<void> {
    await this.client.$transaction(async (prismaTx) => {
      const tx = createPrismaTransactionContext(prismaTx);
      await this.markApproved(extractPrismaClientFromContext(tx), notification, attemptId, intentId, payment);
    });
  }

  private async persistNonApproved(
    notification: MercadoPagoWebhookNotification,
    attemptId: string,
    intentId: string,
    payment: ProviderPaymentSnapshot,
  ): Promise<void> {
    const needsReconciliation = payment.status === "IN_MEDIATION";
    await this.client.$transaction(async (tx) => {
      const attempt = await tx.paymentAttempt.findUniqueOrThrow({
        where: { id: attemptId },
        select: { status: true, paymentIntent: { select: { bookingHold: { select: { professionalProfileId: true, serviceId: true } } } } },
      });
      const slot = attempt.paymentIntent.bookingHold;
      if (slot && this.slotLock) await this.slotLock.lockSlotForHold(slot.professionalProfileId, slot.serviceId, createPrismaTransactionContext(tx));
      const current = await tx.paymentAttempt.findUniqueOrThrow({ where: { id: attemptId }, select: { status: true } });
      if (current.status === "APPROVED") {
        await tx.paymentIntent.update({
          where: { id: intentId },
          data: { eligibilityStatus: "RECONCILIATION_REQUIRED", version: { increment: 1 } },
        });
        await tx.paymentWebhookInbox.update({
          where: { provider_eventId: { provider: "MERCADO_PAGO", eventId: notification.eventId } },
          data: { status: "RECONCILIATION_REQUIRED", lastErrorCode: "APPROVED_PAYMENT_STATUS_CHANGED" },
        });
        return;
      }

      const nextStatus =
        payment.status === "REJECTED" ? "REJECTED" :
          payment.status === "CANCELLED" ? "CANCELLED" :
            current.status === "CREATING" ? "PENDING" : current.status;

      await tx.paymentAttempt.update({
        where: { id: attemptId },
        data: {
          status: needsReconciliation && current.status !== "OUTCOME_UNKNOWN" ? "OUTCOME_UNKNOWN" : nextStatus,
          providerPaymentId: payment.providerPaymentId,
          sanitizedErrorCode: needsReconciliation ? "PAYMENT_IN_MEDIATION" : null,
        },
      });
      if (needsReconciliation) {
        await tx.paymentIntent.update({
          where: { id: intentId },
          data: { eligibilityStatus: "RECONCILIATION_REQUIRED", version: { increment: 1 } },
        });
      }
      await tx.paymentWebhookInbox.update({
        where: { provider_eventId: { provider: "MERCADO_PAGO", eventId: notification.eventId } },
        data: {
          status: needsReconciliation ? "RECONCILIATION_REQUIRED" : "PROCESSED",
          processedAt: this.now(),
          lastErrorCode: needsReconciliation ? "PAYMENT_IN_MEDIATION" : null,
        },
      });
    });
  }

  private async markReconciliation(
    notification: MercadoPagoWebhookNotification,
    reason: string,
    attemptId?: string,
    intentId?: string,
    payment?: ProviderPaymentSnapshot,
  ): Promise<void> {
    await this.client.$transaction(async (tx) => {
      if (attemptId && this.slotLock) {
        const attempt = await tx.paymentAttempt.findUnique({
          where: { id: attemptId },
          select: { paymentIntent: { select: { bookingHold: { select: { professionalProfileId: true, serviceId: true } } } } },
        });
        const slot = attempt?.paymentIntent.bookingHold;
        if (slot) await this.slotLock.lockSlotForHold(slot.professionalProfileId, slot.serviceId, createPrismaTransactionContext(tx));
      }
      if (attemptId) {
        // The shared slot lock serializes this transition with checkout replay.
        await tx.paymentAttempt.updateMany({
          where: { id: attemptId, status: { in: ["CREATING", "PENDING", "OUTCOME_UNKNOWN"] } },
          data: {
            status: "OUTCOME_UNKNOWN",
            ...(payment ? { providerPaymentId: payment.providerPaymentId } : {}),
            sanitizedErrorCode: reason,
          },
        });
      }
      if (intentId) {
        await tx.paymentIntent.update({
          where: { id: intentId },
          data: { eligibilityStatus: "RECONCILIATION_REQUIRED", version: { increment: 1 } },
        });
      }
      await tx.paymentWebhookInbox.update({
        where: { provider_eventId: { provider: "MERCADO_PAGO", eventId: notification.eventId } },
        data: {
          status: "RECONCILIATION_REQUIRED",
          processedAt: this.now(),
          lastErrorCode: reason,
        },
      });
    });
    console.error("[Payments] Mercado Pago webhook requiere conciliación", {
      eventId: notification.eventId,
      paymentId: notification.paymentId,
      reason,
    });
  }
}
