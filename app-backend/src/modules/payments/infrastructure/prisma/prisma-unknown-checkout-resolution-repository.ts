import { extractPrismaClientFromContext } from "@/shared/database/prisma-transaction-context";
import type { TransactionContext } from "@/shared/types/transaction-context";
import type {
  UnknownCheckoutAttemptSnapshot,
  UnknownCheckoutResolutionRepositoryPort,
} from "../../application/ports/unknown-checkout-resolution-repository.port";

export class PrismaUnknownCheckoutResolutionRepository
  implements UnknownCheckoutResolutionRepositoryPort
{
  async findAttemptForResolution(
    attemptId: string,
    tx: TransactionContext,
  ): Promise<UnknownCheckoutAttemptSnapshot | null> {
    const db = extractPrismaClientFromContext(tx);
    const attempt = await db.paymentAttempt.findUnique({
      where: { id: attemptId },
      select: {
        id: true,
        status: true,
        providerPaymentId: true,
        providerPreferenceId: true,
        paymentIntent: {
          select: {
            id: true,
            eligibilityStatus: true,
            bookingHold: {
              select: {
                id: true,
                status: true,
                heldExpiresAt: true,
                professionalProfileId: true,
                serviceId: true,
              },
            },
          },
        },
      },
    });
    if (!attempt) return null;

    return {
      id: attempt.id,
      status: attempt.status,
      providerPaymentId: attempt.providerPaymentId,
      providerPreferenceId: attempt.providerPreferenceId,
      paymentIntentId: attempt.paymentIntent.id,
      eligibilityStatus: attempt.paymentIntent.eligibilityStatus,
      hold: attempt.paymentIntent.bookingHold,
    };
  }

  async markRejectedAndAudit(
    input: {
      attemptId: string;
      intentId: string;
      actorUserId: number;
      evidence: string;
      retryAllowed: boolean;
    },
    tx: TransactionContext,
  ): Promise<boolean> {
    const db = extractPrismaClientFromContext(tx);
    const changed = await db.paymentAttempt.updateMany({
      where: {
        id: input.attemptId,
        status: "OUTCOME_UNKNOWN",
        providerPaymentId: null,
        providerPreferenceId: null,
      },
      data: {
        status: "REJECTED",
        sanitizedErrorCode: "ADMIN_CONFIRMED_PREFERENCE_NOT_CREATED",
      },
    });
    if (changed.count !== 1) return false;

    const intentChanged = await db.paymentIntent.updateMany({
      where: {
        id: input.intentId,
        eligibilityStatus: { in: ["OPEN", "RECONCILIATION_REQUIRED"] },
      },
      data: {
        eligibilityStatus: input.retryAllowed ? "OPEN" : "RESOLVED",
        version: { increment: 1 },
      },
    });
    if (intentChanged.count !== 1) return false;

    await db.paymentAttemptResolutionAudit.create({
      data: {
        paymentAttemptId: input.attemptId,
        paymentIntentId: input.intentId,
        actorUserId: input.actorUserId,
        action: "CONFIRMED_PREFERENCE_NOT_CREATED",
        evidence: input.evidence,
      },
    });

    return true;
  }
}
