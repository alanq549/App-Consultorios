import { PrismaClient, ReviewOutboxStatus } from "@prisma/client";
import prisma from "@/shared/database/prisma";
import { AppError } from "@/shared/errors/AppError";

const MAX_REDRIVES = 3;

export class PrismaReviewOutboxOperations {
  constructor(private readonly client: PrismaClient = prisma) {}

  async listDeadEvents() {
    return this.client.reviewOutboxEvent.findMany({
      where: { status: ReviewOutboxStatus.DEAD },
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

  async redriveDeadEvent(input: {
    eventId: string;
    actorUserId: number;
    reasonCode: string;
    reasonText?: string;
  }): Promise<void> {
    const actor = await this.client.user.findUnique({
      where: { id: input.actorUserId },
      select: { id: true, role: true },
    });
    if (!actor || actor.role !== "ADMIN") throw new AppError("No autorizado para operar el outbox de Reviews.", 403);
    if (!input.reasonCode.trim()) throw new AppError("El motivo del redrive es obligatorio.", 400);

    await this.client.$transaction(async (tx) => {
      const [event] = await tx.$queryRaw<Array<{ id: number; status: string; redriveCount: number }>>`
        SELECT "id", "status", "redriveCount"
        FROM "ReviewOutboxEvent"
        WHERE "eventId" = ${input.eventId}::uuid
        FOR UPDATE
      `;
      if (!event || event.status !== ReviewOutboxStatus.DEAD) {
        throw new AppError("El evento no está en estado DEAD.", 409);
      }
      if (event.redriveCount >= MAX_REDRIVES) {
        throw new AppError("El evento alcanzó el máximo de redrives; requiere revisión operativa.", 409);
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
          status: ReviewOutboxStatus.PENDING,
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
