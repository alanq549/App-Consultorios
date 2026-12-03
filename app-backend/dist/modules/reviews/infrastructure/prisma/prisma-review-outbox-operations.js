"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaReviewOutboxOperations = void 0;
const client_1 = require("@prisma/client");
const prisma_1 = __importDefault(require("../../../../src/shared/database/prisma"));
const AppError_1 = require("../../../../src/shared/errors/AppError");
const MAX_REDRIVES = 3;
class PrismaReviewOutboxOperations {
    constructor(client = prisma_1.default) {
        this.client = client;
    }
    async listDeadEvents() {
        return this.client.reviewOutboxEvent.findMany({
            where: { status: client_1.ReviewOutboxStatus.DEAD },
            orderBy: [{ deadLetterAt: "asc" }, { id: "asc" }],
            take: 100,
            select: {
                eventId: true,
                reviewId: true,
                aggregateVersion: true,
                professionalProfileId: true,
                attemptCount: true,
                redriveCount: true,
                lastErrorCode: true,
                createdAt: true,
                deadLetterAt: true,
            },
        });
    }
    async redriveDeadEvent(input) {
        const actor = await this.client.user.findUnique({
            where: { id: input.actorUserId },
            select: { id: true, role: true },
        });
        if (!actor || actor.role !== "ADMIN")
            throw new AppError_1.AppError("No autorizado para operar el outbox de Reviews.", 403);
        if (!input.reasonCode.trim())
            throw new AppError_1.AppError("El motivo del redrive es obligatorio.", 400);
        await this.client.$transaction(async (tx) => {
            const [event] = await tx.$queryRaw `
        SELECT "id", "status", "redriveCount"
        FROM "ReviewOutboxEvent"
        WHERE "eventId" = ${input.eventId}::uuid
        FOR UPDATE
      `;
            if (!event || event.status !== client_1.ReviewOutboxStatus.DEAD) {
                throw new AppError_1.AppError("El evento no está en estado DEAD.", 409);
            }
            if (event.redriveCount >= MAX_REDRIVES) {
                throw new AppError_1.AppError("El evento alcanzó el máximo de redrives; requiere revisión operativa.", 409);
            }
            const generation = event.redriveCount + 1;
            await tx.reviewOutboxRedriveAudit.create({
                data: {
                    eventId: input.eventId,
                    action: "REDRIVE",
                    generation,
                    actorRef: `admin:${actor.id}`,
                    reasonCode: input.reasonCode.trim(),
                    reasonText: input.reasonText?.trim() || null,
                },
            });
            await tx.reviewOutboxEvent.update({
                where: { id: event.id },
                data: {
                    status: client_1.ReviewOutboxStatus.PENDING,
                    redriveCount: generation,
                    attemptCount: 0,
                    nextAttemptAt: new Date(),
                    deadLetterAt: null,
                    lastErrorCode: null,
                    processedAt: null,
                },
            });
        });
    }
}
exports.PrismaReviewOutboxOperations = PrismaReviewOutboxOperations;
