import { Prisma, PrismaClient } from "@prisma/client";
import prisma from "@/shared/database/prisma";
import { createPrismaTransactionContext } from "@/shared/database/prisma-transaction-context";
import type { AppointmentEventPublisher, AppointmentEventEnvelope } from "../../application/ports/appointment-event-publisher.port";
import type { OutboxNotificationConsumer } from "../../application/ports/outbox-notification-consumer.port";
import {
  OUTBOX_BATCH_SIZE,
  OUTBOX_DEAD_RETENTION_MS,
  OUTBOX_DELIVERED_RETENTION_MS,
  OUTBOX_LEASE_MS,
  OUTBOX_LEASE_RENEW_MS,
  OUTBOX_MAX_ATTEMPTS_PER_GENERATION,
  OUTBOX_MAX_REDRIVES,
  outboxEqualJitterDelayMs,
} from "../../domain/outbox-retry-policy";

interface ClaimedEvent extends AppointmentEventEnvelope {
  id: number;
  status: "LEASED";
  attemptCount: number;
  totalAttemptCount: number;
  deliveryGeneration: number;
  leaseToken: string;
  leaseUntil: Date;
}

let backlogAlertActive = false;

const KNOWN_OUTBOX_ERROR_CODES = new Set([
  "OUTBOX_REDRIVE_AUDIT_REQUIRED",
  "OUTBOX_EVENT_NOT_DEAD",
  "OUTBOX_REDRIVE_LIMIT_REACHED",
  "OUTBOX_LEASE_FENCED",
  "OUTBOX_ATTEMPT_FENCED",
  "NOTIFICATION_EVENT_QUARANTINED",
  "INVALID_APPOINTMENT_OUTBOX_PAYLOAD",
  "INVALID_APPOINTMENT_STATUS_OUTBOX_PAYLOAD",
]);

export interface OutboxBatchResult {
  claimed: number;
  delivered: number;
  retried: number;
  deadLettered: number;
}

export interface OutboxRedriveCommand {
  actorRef: string;
  reasonCode: string;
  reasonText?: string;
  evidence?: Prisma.InputJsonValue;
}

export interface AppointmentOutboxMetrics {
  pendingCount: number;
  oldestPendingAgeMs: number;
  expiredLeaseCount: number;
  deadLetterCount: number;
  oldestDeadAgeMs: number;
  blockedAggregateCount: number;
}

export class PrismaAppointmentOutboxDispatcher {
  constructor(
    private readonly publisher: AppointmentEventPublisher,
    private readonly notificationConsumer: OutboxNotificationConsumer,
    private readonly client: PrismaClient = prisma,
    private readonly random: () => number = Math.random,
    private readonly alert: (message: string, data: unknown) => void = (message, data) => console.error(message, data),
    private readonly leaseRenewIntervalMs = OUTBOX_LEASE_RENEW_MS,
  ) {}

  /** Operator entry point; callers must authorize the actor before invoking this method. */
  async redriveDeadEvent(eventId: string, command: OutboxRedriveCommand): Promise<void> {
    if (!command.actorRef.trim() || !command.reasonCode.trim()) {
      throw new Error("OUTBOX_REDRIVE_AUDIT_REQUIRED");
    }
    await this.client.$transaction(async (tx) => {
      const [event] = await tx.$queryRaw<Array<{ id: number; status: string; redriveCount: number }>>`
        SELECT "id", "status", "redriveCount"
        FROM "AppointmentOutboxEvent"
        WHERE "eventId" = ${eventId}::uuid
        FOR UPDATE
      `;
      if (!event || event.status !== "DEAD") throw new Error("OUTBOX_EVENT_NOT_DEAD");
      if (event.redriveCount >= OUTBOX_MAX_REDRIVES) {
        throw new Error("OUTBOX_REDRIVE_LIMIT_REACHED; record KEEP_DEAD or REQUEST_POLICY_CHANGE");
      }
      const last = await tx.outboxRedriveAudit.aggregate({ where: { eventId }, _max: { auditSequence: true } });
      const nextSequence = (last._max.auditSequence ?? 0) + 1;
      const redriveNumber = event.redriveCount + 1;
      await tx.outboxRedriveAudit.create({
        data: {
          eventId,
          auditSequence: nextSequence,
          action: "REDRIVE",
          redriveNumber,
          actorRef: command.actorRef,
          reasonCode: command.reasonCode,
          reasonText: command.reasonText,
          evidence: command.evidence,
        },
      });
      await tx.appointmentOutboxEvent.update({
        where: { id: event.id },
        data: {
          status: "PENDING",
          redriveCount: redriveNumber,
          deliveryGeneration: { increment: 1 },
          attemptCount: 0,
          nextAttemptAt: new Date(),
          deadLetterAt: null,
          lastErrorCode: null,
          leaseToken: null,
          leaseUntil: null,
        },
      });
    });
  }

  async recordDeadEventDecision(
    eventId: string,
    action: "KEEP_DEAD" | "REQUEST_POLICY_CHANGE",
    command: OutboxRedriveCommand,
  ): Promise<void> {
    if (!command.actorRef.trim() || !command.reasonCode.trim()) throw new Error("OUTBOX_REDRIVE_AUDIT_REQUIRED");
    await this.client.$transaction(async (tx) => {
      const event = await tx.appointmentOutboxEvent.findUnique({ where: { eventId }, select: { id: true, status: true } });
      if (!event || event.status !== "DEAD") throw new Error("OUTBOX_EVENT_NOT_DEAD");
      const last = await tx.outboxRedriveAudit.aggregate({ where: { eventId }, _max: { auditSequence: true } });
      await tx.outboxRedriveAudit.create({
        data: {
          eventId,
          auditSequence: (last._max.auditSequence ?? 0) + 1,
          action,
          actorRef: command.actorRef,
          reasonCode: command.reasonCode,
          reasonText: command.reasonText,
          evidence: command.evidence,
        },
      });
    });
  }

  async dispatchBatch(
    batchSize = OUTBOX_BATCH_SIZE,
    onlyEventId?: number,
    now = new Date(),
  ): Promise<OutboxBatchResult> {
    if (!Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > OUTBOX_BATCH_SIZE) {
      throw new RangeError(`batchSize debe estar entre 1 y ${OUTBOX_BATCH_SIZE}`);
    }
    const claimed = await this.claim(batchSize, now, onlyEventId);
    const result: OutboxBatchResult = { claimed: claimed.length, delivered: 0, retried: 0, deadLettered: 0 };

    for (const event of claimed) {
      let leaseLost = false;
      const renewTimer = setInterval(() => {
        void this.renewLease(event).then((renewed) => { if (!renewed) leaseLost = true; })
          .catch((error) => { leaseLost = true; this.alert("[Outbox] lease renewal failed", { eventId: event.eventId, errorCode: appointmentOutboxErrorCode(error) }); });
      }, this.leaseRenewIntervalMs);

      try {
        await this.publisher.publish(event);
        if (leaseLost) throw new Error("OUTBOX_LEASE_FENCED");
        const disposition = await this.finishSuccess(event);
        if (disposition === "DELIVERED") result.delivered += 1;
        if (disposition === "QUARANTINED") {
          result.deadLettered += 1;
          this.alert("[Outbox] notification event quarantined", { eventId: event.eventId, aggregateId: event.aggregateId, errorCode: "NOTIFICATION_EVENT_QUARANTINED" });
        }
      } catch (error) {
        const disposition = await this.finishFailure(event, error);
        if (disposition === "RETRIED") result.retried += 1;
        if (disposition === "DEAD") {
          result.deadLettered += 1;
          this.alert("[Outbox] event reached dead-letter queue", {
            eventId: event.eventId,
            aggregateId: event.aggregateId,
            errorCode: appointmentOutboxErrorCode(error),
          });
        }
      } finally {
        clearInterval(renewTimer);
      }
    }
    const metrics = await this.collectMetrics(now);
    if (metrics.oldestPendingAgeMs > 5 * 60_000 && !backlogAlertActive) {
      backlogAlertActive = true;
      this.alert("[Outbox] pending backlog exceeds five minutes", metrics);
    } else if (metrics.oldestPendingAgeMs <= 5 * 60_000) {
      backlogAlertActive = false;
    }
    return result;
  }

  async collectMetrics(now = new Date()): Promise<AppointmentOutboxMetrics> {
    const [pending, expiredLeases, dead, blocked] = await Promise.all([
      this.client.appointmentOutboxEvent.aggregate({
        where: { status: "PENDING" },
        _count: { _all: true },
        _min: { createdAt: true },
      }),
      this.client.appointmentOutboxEvent.count({ where: { status: "LEASED", leaseUntil: { lte: now } } }),
      this.client.appointmentOutboxEvent.aggregate({
        where: { status: "DEAD" },
        _count: { _all: true },
        _min: { deadLetterAt: true },
      }),
      this.client.$queryRaw<Array<{ count: bigint }>>`
        SELECT COUNT(DISTINCT later."aggregateId") AS count
        FROM "AppointmentOutboxEvent" later
        WHERE later."status" IN ('PENDING', 'LEASED')
          AND EXISTS (
            SELECT 1 FROM "AppointmentOutboxEvent" prior
            WHERE prior."aggregateId" = later."aggregateId"
              AND (prior."aggregateVersion", prior."eventOrdinal") < (later."aggregateVersion", later."eventOrdinal")
              AND prior."status" = 'DEAD'
          )
      `,
    ]);
    const oldestPending = pending._min.createdAt?.getTime() ?? now.getTime();
    const oldestDead = dead._min.deadLetterAt?.getTime() ?? now.getTime();
    return {
      pendingCount: pending._count._all,
      oldestPendingAgeMs: Math.max(0, now.getTime() - oldestPending),
      expiredLeaseCount: expiredLeases,
      deadLetterCount: dead._count._all,
      oldestDeadAgeMs: dead._min.deadLetterAt ? Math.max(0, now.getTime() - oldestDead) : 0,
      blockedAggregateCount: Number(blocked[0]?.count ?? 0),
    };
  }

  private async claim(batchSize: number, now: Date, onlyEventId?: number): Promise<ClaimedEvent[]> {
    return this.client.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<ClaimedEvent[]>(Prisma.sql`
        WITH ready AS (
          SELECT e."id"
          FROM "AppointmentOutboxEvent" e
          WHERE (
              (e."status" = 'PENDING' AND e."nextAttemptAt" <= ${now})
              OR (e."status" = 'LEASED' AND e."leaseUntil" <= ${now})
            )
            AND (${onlyEventId ?? null}::integer IS NULL OR e."id" = ${onlyEventId ?? null})
            AND NOT EXISTS (
              SELECT 1
              FROM "AppointmentOutboxEvent" prior
              WHERE prior."aggregateId" = e."aggregateId"
                AND (prior."aggregateVersion", prior."eventOrdinal") < (e."aggregateVersion", e."eventOrdinal")
                AND prior."status" <> 'DELIVERED'
            )
          ORDER BY e."createdAt", e."aggregateId", e."aggregateVersion", e."eventOrdinal"
          LIMIT ${batchSize}
          FOR UPDATE OF e SKIP LOCKED
        )
        UPDATE "AppointmentOutboxEvent" e
        SET "status" = 'LEASED',
            "leaseToken" = gen_random_uuid(),
            "leaseUntil" = ${new Date(now.getTime() + OUTBOX_LEASE_MS)},
            "attemptCount" = e."attemptCount" + 1,
            "totalAttemptCount" = e."totalAttemptCount" + 1
        FROM ready
        WHERE e."id" = ready."id"
        RETURNING e.*
      `);

      if (rows.length > 0) {
        const attemptKeys = rows.map((row) => ({
          eventId: row.eventId,
          deliveryGeneration: row.deliveryGeneration,
        }));
        await tx.outboxAttempt.updateMany({
          where: { OR: attemptKeys, finishedAt: null },
          data: { outcome: "ABANDONED", finishedAt: now, errorCode: "LEASE_EXPIRED" },
        });
        await tx.outboxAttempt.createMany({
          data: rows.map((row) => ({
            eventId: row.eventId,
            deliveryGeneration: row.deliveryGeneration,
            attemptNumber: row.attemptCount,
            startedAt: now,
          })),
        });
      }
      return rows;
    });
  }

  private async renewLease(event: ClaimedEvent): Promise<boolean> {
    const now = new Date();
    const result = await this.client.appointmentOutboxEvent.updateMany({
      where: { id: event.id, status: "LEASED", leaseToken: event.leaseToken, leaseUntil: { gt: now } },
      data: { leaseUntil: new Date(now.getTime() + OUTBOX_LEASE_MS) },
    });
    return result.count === 1;
  }

  private async finishSuccess(event: ClaimedEvent): Promise<"FENCED" | "DELIVERED" | "QUARANTINED"> {
    const now = new Date();
    return this.client.$transaction(async (tx) => {
      const current = await tx.appointmentOutboxEvent.findUnique({ where: { id: event.id } });
      if (!ownsLease(current, event.leaseToken, now)) return "FENCED";

      const disposition = await this.notificationConsumer.consume(event, createPrismaTransactionContext(tx));
      if (disposition === "QUARANTINED") {
        const attempt = await tx.outboxAttempt.updateMany({
          where: { eventId: event.eventId, deliveryGeneration: event.deliveryGeneration, attemptNumber: event.attemptCount, outcome: "STARTED" },
          data: { outcome: "FAILED", finishedAt: now, errorCode: "NOTIFICATION_EVENT_QUARANTINED" },
        });
        if (attempt.count !== 1) throw new Error("OUTBOX_ATTEMPT_FENCED");
        const dead = await tx.appointmentOutboxEvent.updateMany({
          where: { id: event.id, status: "LEASED", leaseToken: event.leaseToken, leaseUntil: { gt: now } },
          data: { status: "DEAD", deadLetterAt: now, lastErrorCode: "NOTIFICATION_EVENT_QUARANTINED", leaseToken: null, leaseUntil: null },
        });
        if (dead.count !== 1) throw new Error("OUTBOX_LEASE_FENCED");
        return "QUARANTINED";
      }
      const attempt = await tx.outboxAttempt.updateMany({
        where: {
          eventId: event.eventId,
          deliveryGeneration: event.deliveryGeneration,
          attemptNumber: event.attemptCount,
          outcome: "STARTED",
        },
        data: { outcome: "SUCCEEDED", finishedAt: now },
      });
      if (attempt.count !== 1) throw new Error("OUTBOX_ATTEMPT_FENCED");
      const updated = await tx.appointmentOutboxEvent.updateMany({
        where: { id: event.id, status: "LEASED", leaseToken: event.leaseToken, leaseUntil: { gt: now } },
        data: {
          status: "DELIVERED",
          deliveredAt: now,
          processedAt: now,
          leaseToken: null,
          leaseUntil: null,
          lastErrorCode: null,
        },
      });
      if (updated.count !== 1) throw new Error("OUTBOX_LEASE_FENCED");
      return "DELIVERED";
    });
  }

  private async finishFailure(event: ClaimedEvent, error: unknown): Promise<"FENCED" | "RETRIED" | "DEAD"> {
    const now = new Date();
    const code = appointmentOutboxErrorCode(error);
    const dead = event.attemptCount >= OUTBOX_MAX_ATTEMPTS_PER_GENERATION;
    const nextAttemptAt = new Date(now.getTime() + outboxEqualJitterDelayMs(event.attemptCount, this.random));
    return this.client.$transaction(async (tx) => {
      const [current] = await tx.$queryRaw<Array<{ status: string; leaseToken: string | null; leaseUntil: Date | null }>>`
        SELECT "status", "leaseToken", "leaseUntil"
        FROM "AppointmentOutboxEvent"
        WHERE "id" = ${event.id}
        FOR UPDATE
      `;
      if (!ownsLease(current ?? null, event.leaseToken, now)) return "FENCED";
      const attempt = await tx.outboxAttempt.updateMany({
        where: {
          eventId: event.eventId,
          deliveryGeneration: event.deliveryGeneration,
          attemptNumber: event.attemptCount,
          outcome: "STARTED",
        },
        data: { outcome: "FAILED", finishedAt: now, errorCode: code },
      });
      if (attempt.count !== 1) return "FENCED";
      const updated = await tx.appointmentOutboxEvent.updateMany({
        where: { id: event.id, status: "LEASED", leaseToken: event.leaseToken, leaseUntil: { gt: now } },
        data: {
          status: dead ? "DEAD" : "PENDING",
          nextAttemptAt,
          deadLetterAt: dead ? now : null,
          leaseToken: null,
          leaseUntil: null,
          lastErrorCode: code,
        },
      });
      if (updated.count !== 1) return "FENCED";
      return dead ? "DEAD" : "RETRIED";
    });
  }
}

function ownsLease(
  event: { status: string; leaseToken: string | null; leaseUntil: Date | null } | null,
  leaseToken: string,
  now: Date,
): boolean {
  return !!event && event.status === "LEASED" && event.leaseToken === leaseToken && !!event.leaseUntil && event.leaseUntil > now;
}

export function appointmentOutboxErrorCode(error: unknown): string {
  if (error instanceof Error) {
    if (KNOWN_OUTBOX_ERROR_CODES.has(error.message)) return error.message;
  }
  const prismaCode = error && typeof error === "object" && "code" in error
    ? String((error as { code: unknown }).code)
    : "";
  const prismaCodes: Record<string, string> = {
    P2002: "DATABASE_CONSTRAINT",
    P2003: "DATABASE_RELATION",
    P2021: "DATABASE_SCHEMA_UNAVAILABLE",
    P2025: "DATABASE_RECORD_MISSING",
  };
  if (Object.prototype.hasOwnProperty.call(prismaCodes, prismaCode)) return prismaCodes[prismaCode];
  return "UNKNOWN_DELIVERY_ERROR";
}

export async function purgeAppointmentOutboxBatch(
  client: PrismaClient = prisma,
  now = new Date(),
  batchSize = OUTBOX_BATCH_SIZE,
): Promise<number> {
  const deliveredBefore = new Date(now.getTime() - OUTBOX_DELIVERED_RETENTION_MS);
  const deadBefore = new Date(now.getTime() - OUTBOX_DEAD_RETENTION_MS);
  return client.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<Array<{ id: number; eventId: string }>>`
      SELECT "id", "eventId"
      FROM "AppointmentOutboxEvent"
      WHERE ("status" = 'DELIVERED' AND "deliveredAt" <= ${deliveredBefore})
         OR ("status" = 'DEAD' AND "deadLetterAt" <= ${deadBefore})
      ORDER BY "createdAt", "id"
      LIMIT ${Math.min(batchSize, OUTBOX_BATCH_SIZE)}
      FOR UPDATE SKIP LOCKED
    `;
    if (rows.length === 0) return 0;
    const eventIds = rows.map((row) => row.eventId);
    await tx.outboxAttempt.deleteMany({ where: { eventId: { in: eventIds } } });
    await tx.outboxRedriveAudit.deleteMany({ where: { eventId: { in: eventIds } } });
    await tx.appointmentOutboxEvent.deleteMany({ where: { id: { in: rows.map((row) => row.id) } } });
    return rows.length;
  });
}
