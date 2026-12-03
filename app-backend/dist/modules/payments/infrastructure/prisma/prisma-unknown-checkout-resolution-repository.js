"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaUnknownCheckoutResolutionRepository = void 0;
const prisma_transaction_context_1 = require("../../../../src/shared/database/prisma-transaction-context");
class PrismaUnknownCheckoutResolutionRepository {
    async findAttemptForResolution(attemptId, tx) {
        const db = (0, prisma_transaction_context_1.extractPrismaClientFromContext)(tx);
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
        if (!attempt)
            return null;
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
    async markRejectedAndAudit(input, tx) {
        const db = (0, prisma_transaction_context_1.extractPrismaClientFromContext)(tx);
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
        if (changed.count !== 1)
            return false;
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
        if (intentChanged.count !== 1)
            return false;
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
exports.PrismaUnknownCheckoutResolutionRepository = PrismaUnknownCheckoutResolutionRepository;
