"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ProfileReviewRatingOutboxConsumer = void 0;
exports.reviewRatingRetryDelayMs = reviewRatingRetryDelayMs;
const client_1 = require("@prisma/client");
const prisma_1 = __importDefault(require("../../../../src/shared/database/prisma"));
const BATCH_SIZE = 100;
const MAX_ATTEMPTS = 8;
const MAX_REDRIVES = 3;
function reviewRatingRetryDelayMs(attempt, random = Math.random) {
    if (!Number.isSafeInteger(attempt) || attempt < 1)
        throw new RangeError("attempt must be a positive integer");
    const cap = Math.min(1000 * 2 ** (attempt - 1), 60 * 60 * 1000);
    return Math.floor(cap / 2 + random() * cap / 2);
}
class ProfileReviewRatingOutboxConsumer {
    constructor(client = prisma_1.default) {
        this.client = client;
    }
    async processBatch(batchSize = BATCH_SIZE, now = new Date()) {
        if (!Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > BATCH_SIZE) {
            throw new RangeError("Invalid Reviews rating projection batch size");
        }
        const events = await this.client.reviewOutboxEvent.findMany({
            where: { status: client_1.ReviewOutboxStatus.PENDING, nextAttemptAt: { lte: now } },
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            take: batchSize,
        });
        const result = { claimed: events.length, processed: 0, failed: 0, deadLettered: 0 };
        for (const event of events) {
            try {
                const processed = await this.processEvent(event.eventId);
                if (processed)
                    result.processed += 1;
            }
            catch (error) {
                result.failed += 1;
                if (await this.recordFailure(event.id, error))
                    result.deadLettered += 1;
            }
        }
        return result;
    }
    async processEvent(eventId) {
        const event = await this.client.reviewOutboxEvent.findUnique({
            where: { eventId },
            select: { professionalProfileId: true, reviewId: true, tenantIdSnapshot: true, status: true },
        });
        if (!event || event.status !== client_1.ReviewOutboxStatus.PENDING)
            return false;
        return this.apply(eventId, event.professionalProfileId, event.reviewId, event.tenantIdSnapshot);
    }
    async apply(eventId, professionalProfileId, reviewId, tenantIdSnapshot) {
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
            const source = await tx.review.findUnique({
                where: { id: reviewId },
                select: { professionalProfileId: true, tenantIdSnapshot: true },
            });
            if (!source
                || source.professionalProfileId !== professionalProfileId
                || source.tenantIdSnapshot !== tenantIdSnapshot
                || event.reviewId !== reviewId
                || event.professionalProfileId !== professionalProfileId
                || event.tenantIdSnapshot !== tenantIdSnapshot) {
                throw new Error("REVIEW_OUTBOX_SOURCE_SCOPE_MISMATCH");
            }
            if ((event.publicationState === "PUBLISHED" && event.effectiveRating === null)
                || (event.publicationState !== "PUBLISHED" && event.effectiveRating !== null)) {
                throw new Error("INVALID_REVIEW_RATING_STATE");
            }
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
        return this.client.$transaction(async (tx) => {
            const [event] = await tx.$queryRaw `
        SELECT "status", "attemptCount" FROM "ReviewOutboxEvent" WHERE "id" = ${id} FOR UPDATE
      `;
            if (!event || event.status !== client_1.ReviewOutboxStatus.PENDING)
                return false;
            const attemptCount = event.attemptCount + 1;
            const dead = attemptCount >= MAX_ATTEMPTS;
            await tx.reviewOutboxEvent.update({
                where: { id },
                data: {
                    attemptCount,
                    status: dead ? client_1.ReviewOutboxStatus.DEAD : client_1.ReviewOutboxStatus.PENDING,
                    nextAttemptAt: new Date(Date.now() + reviewRatingRetryDelayMs(attemptCount)),
                    deadLetterAt: dead ? new Date() : null,
                    lastErrorCode: projectionErrorCode(error),
                },
            });
            return dead;
        });
    }
}
exports.ProfileReviewRatingOutboxConsumer = ProfileReviewRatingOutboxConsumer;
function projectionErrorCode(error) {
    const candidate = error instanceof Error ? error.message : "";
    return /^[A-Z][A-Z0-9_]{1,119}$/.test(candidate) ? candidate : "REVIEW_RATING_PROJECTION_ERROR";
}
