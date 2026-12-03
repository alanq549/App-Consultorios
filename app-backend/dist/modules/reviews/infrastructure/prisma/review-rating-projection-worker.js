"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ReviewRatingProjectionWorker = void 0;
const client_1 = require("@prisma/client");
const prisma_1 = __importDefault(require("../../../../src/shared/database/prisma"));
const BATCH_SIZE = 100;
const MAX_ATTEMPTS = 8;
class ReviewRatingProjectionWorker {
    constructor(client = prisma_1.default) {
        this.client = client;
    }
    async processBatch(batchSize = BATCH_SIZE) {
        if (!Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > BATCH_SIZE) {
            throw new RangeError("Invalid Reviews rating projection batch size");
        }
        const events = await this.client.reviewOutboxEvent.findMany({
            where: { status: client_1.ReviewOutboxStatus.PENDING },
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            take: batchSize,
        });
        const result = { claimed: events.length, processed: 0, failed: 0 };
        for (const event of events) {
            try {
                const processed = await this.apply(event.eventId, event.professionalProfileId);
                if (processed)
                    result.processed += 1;
            }
            catch (error) {
                result.failed += 1;
                await this.recordFailure(event.id, error);
            }
        }
        return result;
    }
    async apply(eventId, professionalProfileId) {
        return this.client.$transaction(async (tx) => {
            // Serialize all rating deltas for one profile before reading the prior aggregate.
            const locked = await tx.$queryRaw `
        SELECT "id" FROM "ProfessionalProfile" WHERE "id" = ${professionalProfileId} FOR UPDATE
      `;
            if (locked.length === 0)
                throw new Error("PROFESSIONAL_PROFILE_NOT_FOUND");
            const event = await tx.reviewOutboxEvent.findUnique({ where: { eventId } });
            if (!event || event.status !== client_1.ReviewOutboxStatus.PENDING)
                return false;
            const prior = await tx.professionalReviewRatingProjection.findUnique({
                where: { reviewId: event.reviewId },
            });
            if (prior && event.aggregateVersion <= prior.lastAppliedVersion) {
                await tx.reviewOutboxEvent.update({
                    where: { id: event.id },
                    data: { status: client_1.ReviewOutboxStatus.PROCESSED, processedAt: new Date(), lastErrorCode: null },
                });
                return false;
            }
            const profile = await tx.professionalProfile.findUniqueOrThrow({
                where: { id: professionalProfileId },
                select: { ratingAvg: true, ratingCount: true },
            });
            const previousRating = prior?.effectiveRating ?? null;
            const nextRating = event.effectiveRating;
            const nextCount = profile.ratingCount - Number(previousRating !== null) + Number(nextRating !== null);
            const nextTotal = profile.ratingAvg * profile.ratingCount
                - (previousRating ?? 0)
                + (nextRating ?? 0);
            const nextAverage = nextCount > 0 ? nextTotal / nextCount : 0;
            await tx.professionalProfile.update({
                where: { id: professionalProfileId },
                data: { ratingAvg: nextAverage, ratingCount: nextCount },
            });
            await tx.professionalReviewRatingProjection.upsert({
                where: { reviewId: event.reviewId },
                create: {
                    reviewId: event.reviewId,
                    professionalProfileId,
                    lastAppliedVersion: event.aggregateVersion,
                    effectiveRating: nextRating,
                },
                update: {
                    professionalProfileId,
                    lastAppliedVersion: event.aggregateVersion,
                    effectiveRating: nextRating,
                },
            });
            await tx.reviewOutboxEvent.update({
                where: { id: event.id },
                data: { status: client_1.ReviewOutboxStatus.PROCESSED, processedAt: new Date(), lastErrorCode: null },
            });
            return true;
        }, { isolationLevel: client_1.Prisma.TransactionIsolationLevel.ReadCommitted });
    }
    async recordFailure(id, error) {
        const event = await this.client.reviewOutboxEvent.findUnique({ where: { id }, select: { attemptCount: true } });
        if (!event)
            return;
        const attemptCount = event.attemptCount + 1;
        await this.client.reviewOutboxEvent.update({
            where: { id },
            data: {
                attemptCount,
                status: attemptCount >= MAX_ATTEMPTS ? client_1.ReviewOutboxStatus.DEAD : client_1.ReviewOutboxStatus.PENDING,
                lastErrorCode: error instanceof Error ? error.message.slice(0, 120) : "UNKNOWN_PROJECTION_ERROR",
            },
        });
    }
}
exports.ReviewRatingProjectionWorker = ReviewRatingProjectionWorker;
