import { PaymentAttempt } from "../../domain/payment-attempt";
import { PaymentIntent } from "../../domain/payment-intent";
import type { PaymentAttemptStatus, PaymentIntentEligibilityStatus } from "../../domain/payment-types";
import type { PaymentCheckoutRepositoryPort } from "../../application/ports/payment-checkout-repository.port";
import type { TransactionContext } from "@/shared/types/transaction-context";
import { extractPrismaClientFromContext } from "@/shared/database/prisma-transaction-context";
import { PaymentDomainError } from "../../domain/payment-errors";

export class PrismaPaymentCheckoutRepository implements PaymentCheckoutRepositoryPort {
  async findLatestForBookingHold(bookingHoldId: string, tx?: TransactionContext) {
    const db = extractPrismaClientFromContext(tx);
    const row = await db.paymentAttempt.findFirst({
      where: { paymentIntent: { bookingHoldId } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: {
        id: true,
        status: true,
        providerPreferenceId: true,
        checkoutUrl: true,
        paymentIntent: {
          select: {
            id: true,
            eligibilityStatus: true,
          },
        },
      },
    });
    if (!row) return null;

    return {
      intentId: row.paymentIntent.id,
      eligibilityStatus: row.paymentIntent.eligibilityStatus as PaymentIntentEligibilityStatus,
      attemptId: row.id,
      attemptStatus: row.status as PaymentAttemptStatus,
      preferenceId: row.providerPreferenceId,
      checkoutUrl: row.checkoutUrl,
    };
  }

  async createIntentWithAttempt(
    intent: PaymentIntent,
    attempt: PaymentAttempt,
    tx: TransactionContext,
  ): Promise<void> {
    const db = extractPrismaClientFromContext(tx);
    if (intent.tenantId === null) {
      throw new PaymentDomainError("El intent de BookingHold requiere un tenant.");
    }
    await db.paymentIntent.create({
      data: {
        id: intent.id,
        bookingHoldId: intent.bookingHoldId,
        tenantId: intent.tenantId,
        affiliationId: intent.affiliationId,
        professionalProfileId: intent.professionalProfileId,
        payeeScope: intent.payeeScope,
        payeeId: intent.payeeId,
        provider: intent.provider,
        merchantConnectionRef: intent.merchantConnectionRef,
        collectionPolicyType: intent.collectionPolicySnapshot.policyType,
        collectionPolicyPrecedence: intent.collectionPolicySnapshot.precedence,
        collectionPolicyVersion: intent.collectionPolicySnapshot.policyVersion,
        collectionAccountId: intent.collectionPolicySnapshot.collectionAccountId,
        collectionEffectiveFrom: intent.collectionPolicySnapshot.effectiveFrom,
        collectionEffectiveTo: intent.collectionPolicySnapshot.effectiveTo,
        collectionApprovedByActor: intent.collectionPolicySnapshot.approvedByActorRef,
        amount: intent.amount,
        currency: intent.currency,
        eligibilityStatus: intent.eligibilityStatus,
        expiresAt: intent.expiresAt,
        version: intent.version,
        createdAt: intent.createdAt,
        updatedAt: intent.updatedAt,
        attempts: {
          create: {
            id: attempt.id,
            provider: intent.provider,
            idempotencyKey: attempt.idempotencyKey,
            requestFingerprint: attempt.requestFingerprint,
            externalReference: attempt.externalReference,
            status: attempt.status,
            createdAt: attempt.createdAt,
            updatedAt: attempt.updatedAt,
          },
        },
      },
    });
  }

  async createAttempt(attempt: PaymentAttempt, tx: TransactionContext): Promise<void> {
    const db = extractPrismaClientFromContext(tx);
    await db.paymentAttempt.create({
      data: {
        id: attempt.id,
        paymentIntentId: attempt.intentId,
        provider: "MERCADO_PAGO",
        idempotencyKey: attempt.idempotencyKey,
        requestFingerprint: attempt.requestFingerprint,
        externalReference: attempt.externalReference,
        status: attempt.status,
        createdAt: attempt.createdAt,
        updatedAt: attempt.updatedAt,
      },
    });
  }

  async markPreferenceCreated(
    attemptId: string,
    preferenceId: string,
    checkoutUrl: string,
    tx?: TransactionContext,
  ): Promise<void> {
    const { count } = await extractPrismaClientFromContext(tx).paymentAttempt.updateMany({
      where: { id: attemptId, status: "CREATING" },
      data: {
        providerPreferenceId: preferenceId,
        checkoutUrl,
        status: "PENDING",
        sanitizedErrorCode: null,
      },
    });
    if (count !== 1) {
      throw new PaymentDomainError("No se pudo persistir el resultado del checkout de forma segura.");
    }
  }

  async markOutcomeUnknown(
    attemptId: string,
    errorCode: string,
    preferenceId?: string,
    tx?: TransactionContext,
  ): Promise<void> {
    const { count } = await extractPrismaClientFromContext(tx).paymentAttempt.updateMany({
      where: { id: attemptId, status: "CREATING" },
      data: {
        status: "OUTCOME_UNKNOWN",
        providerPreferenceId: preferenceId,
        sanitizedErrorCode: errorCode,
      },
    });
    if (count !== 1) {
      throw new PaymentDomainError("No se pudo persistir el resultado incierto del checkout.");
    }
  }

  async markRejected(
    attemptId: string,
    errorCode: string,
    tx?: TransactionContext,
  ): Promise<void> {
    const { count } = await extractPrismaClientFromContext(tx).paymentAttempt.updateMany({
      where: { id: attemptId, status: "CREATING" },
      data: { status: "REJECTED", sanitizedErrorCode: errorCode },
    });
    if (count !== 1) {
      throw new PaymentDomainError("No se pudo persistir el rechazo del checkout.");
    }
  }

  async markCancelled(attemptId: string, tx?: TransactionContext): Promise<void> {
    const { count } = await extractPrismaClientFromContext(tx).paymentAttempt.updateMany({
      where: { id: attemptId, status: "OUTCOME_UNKNOWN" },
      data: { status: "CANCELLED", sanitizedErrorCode: null },
    });
    if (count !== 1) {
      throw new PaymentDomainError("No se pudo persistir la cancelación del checkout.");
    }
  }
}
