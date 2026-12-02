import { Prisma, PrismaClient, NotificationType } from "@prisma/client";
import prisma from "@/shared/database/prisma";
import { enqueueApprovedEmailDelivery } from "./notification-email-delivery-enqueuer";

const CONSUMER = "notifications-producer-outbox-v2";
const BATCH_SIZE = 50;
const LEASE_MS = 60_000;
const MAX_ATTEMPTS = 8;

interface ClaimedEvent {
  id: number;
  eventId: string;
  eventType: string;
  eventVersion: number;
  audienceScope: "TENANT" | "PERSONAL" | "GLOBAL";
  tenantIdSnapshot: number | null;
  payload: Prisma.JsonValue;
  attemptCount: number;
  leaseToken: string;
}

interface NotificationPayload {
  recipientUserId: number;
  appointmentId: number | null;
  type: NotificationType;
  title: string;
  message: string;
}

function parsePayload(value: Prisma.JsonValue): NotificationPayload | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const payload = value as Record<string, unknown>;
  if (!Number.isSafeInteger(payload.recipientUserId) || typeof payload.title !== "string" || typeof payload.message !== "string") return null;
  if (payload.appointmentId !== null && !Number.isSafeInteger(payload.appointmentId)) return null;
  if (typeof payload.type !== "string" || !Object.values(NotificationType).includes(payload.type as NotificationType)) return null;
  if (payload.title.length > 180 || payload.message.length > 2000) return null;
  return payload as unknown as NotificationPayload;
}

function validAudience(event: ClaimedEvent): boolean {
  if (event.eventVersion !== 2) return false;
  if (event.audienceScope === "TENANT") return typeof event.tenantIdSnapshot === "number" && Number.isSafeInteger(event.tenantIdSnapshot);
  return (event.audienceScope === "PERSONAL" || event.audienceScope === "GLOBAL") && event.tenantIdSnapshot === null;
}

function retryDelay(attempt: number): number {
  const cap = Math.min(60 * 60_000, 5_000 * 2 ** Math.max(0, attempt - 1));
  return Math.floor(cap / 2 + Math.random() * cap / 2);
}

export class NotificationProducerOutboxWorker {
  constructor(
    private readonly client: PrismaClient = prisma,
    private readonly alert: (message: string, fields: unknown) => void = (message, fields) => console.error(message, fields),
  ) {}

  async processBatch(batchSize = BATCH_SIZE, now = new Date()): Promise<{ claimed: number; delivered: number; dead: number }> {
    if (!Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > BATCH_SIZE) throw new RangeError("Invalid Notifications outbox batch size");
    const events = await this.claim(batchSize, now);
    const result = { claimed: events.length, delivered: 0, dead: 0 };
    for (const event of events) {
      try {
        const outcome = await this.process(event);
        if (outcome === "DELIVERED") result.delivered += 1;
        if (outcome === "DEAD") {
          result.dead += 1;
          this.alert("[Notifications] producer event reached DLQ", { eventId: event.eventId, errorCode: "INVALID_NOTIFICATION_EVENT" });
        }
      } catch (error) {
        const dead = await this.recordFailure(event, error);
        if (dead) {
          result.dead += 1;
          this.alert("[Notifications] producer event reached DLQ", { eventId: event.eventId, errorCode: errorCode(error) });
        }
      }
    }
    return result;
  }

  private async claim(batchSize: number, now: Date): Promise<ClaimedEvent[]> {
    return this.client.$transaction(async (tx) => tx.$queryRaw<ClaimedEvent[]>(Prisma.sql`
      WITH ready AS (
        SELECT "id" FROM "NotificationProducerEvent"
        WHERE ("status" = 'PENDING' AND "nextAttemptAt" <= ${now})
           OR ("status" = 'LEASED' AND "leaseUntil" <= ${now})
        ORDER BY "createdAt", "id"
        LIMIT ${batchSize}
        FOR UPDATE SKIP LOCKED
      )
      UPDATE "NotificationProducerEvent" event
      SET "status" = 'LEASED', "leaseToken" = gen_random_uuid(),
          "leaseUntil" = ${new Date(now.getTime() + LEASE_MS)}, "attemptCount" = event."attemptCount" + 1
      FROM ready WHERE event."id" = ready."id"
      RETURNING event.*
    `));
  }

  private async process(event: ClaimedEvent): Promise<"DELIVERED" | "DEAD"> {
    const payload = parsePayload(event.payload);
    const audienceValid = validAudience(event);
    if (event.eventType !== "NOTIFICATION_REQUESTED" || !payload || !audienceValid) {
      await this.client.$transaction(async (tx) => {
        await tx.notificationEventInbox.createMany({ data: [{ consumerName: CONSUMER, eventId: event.eventId, eventType: event.eventType, eventVersion: event.eventVersion, status: "QUARANTINED", errorCode: "INVALID_NOTIFICATION_EVENT" }], skipDuplicates: true });
        await tx.notificationProducerEvent.updateMany({
          where: { id: event.id, status: "LEASED", leaseToken: event.leaseToken },
          data: { status: "DEAD", deadLetterAt: new Date(), leaseToken: null, leaseUntil: null, lastErrorCode: "INVALID_NOTIFICATION_EVENT" },
        });
      });
      return "DEAD";
    }

    return this.client.$transaction(async (tx) => {
      const inbox = await tx.notificationEventInbox.createMany({
        data: [{ consumerName: CONSUMER, eventId: event.eventId, eventType: event.eventType, eventVersion: event.eventVersion, status: "PROCESSED", processedAt: new Date() }],
        skipDuplicates: true,
      });
      let materialize = inbox.count === 1;
      if (!materialize) {
        const existing = await tx.notificationEventInbox.findUnique({ where: { consumerName_eventId: { consumerName: CONSUMER, eventId: event.eventId } }, select: { id: true, status: true } });
        if (existing?.status === "QUARANTINED") {
          await tx.notificationEventInbox.update({ where: { id: existing.id }, data: { status: "PROCESSED", errorCode: null, eventVersion: event.eventVersion, processedAt: new Date() } });
          materialize = true;
        }
      }
      if (materialize) {
        await tx.notification.createMany({
          data: [{
            userId: payload.recipientUserId,
            appointmentId: payload.appointmentId,
            type: payload.type,
            title: payload.title,
            message: payload.message,
            sourceEventId: event.eventId,
            tenantIdSnapshot: event.tenantIdSnapshot,
          }],
          skipDuplicates: true,
        });
        const notification = await tx.notification.findUnique({ where: { sourceEventId_userId: { sourceEventId: event.eventId, userId: payload.recipientUserId } }, select: { id: true } });
        if (notification) await enqueueApprovedEmailDelivery(tx, { sourceEventId: event.eventId, userId: payload.recipientUserId, notificationId: notification.id, type: payload.type });
      }
      const done = await tx.notificationProducerEvent.updateMany({
        where: { id: event.id, status: "LEASED", leaseToken: event.leaseToken },
        data: { status: "DELIVERED", deliveredAt: new Date(), leaseToken: null, leaseUntil: null, lastErrorCode: null },
      });
      if (done.count !== 1) throw new Error("NOTIFICATION_OUTBOX_LEASE_FENCED");
      return "DELIVERED" as const;
    });
  }

  private async recordFailure(event: ClaimedEvent, error: unknown): Promise<boolean> {
    const now = new Date();
    const dead = event.attemptCount >= MAX_ATTEMPTS;
    const updated = await this.client.notificationProducerEvent.updateMany({
      where: { id: event.id, status: "LEASED", leaseToken: event.leaseToken, leaseUntil: { gt: now } },
      data: {
        status: dead ? "DEAD" : "PENDING",
        deadLetterAt: dead ? now : null,
        nextAttemptAt: new Date(now.getTime() + retryDelay(event.attemptCount)),
        leaseToken: null,
        leaseUntil: null,
        lastErrorCode: errorCode(error),
      },
    });
    return dead && updated.count === 1;
  }
}

function errorCode(error: unknown): string {
  return error instanceof Error ? error.message.slice(0, 120) : "UNKNOWN_NOTIFICATION_OUTBOX_ERROR";
}
