import { Prisma, PrismaClient } from "@prisma/client";
import prisma from "@/shared/database/prisma";
import type { NotificationEmailRecipientPort } from "../../application/ports/email-recipient.port";
import { NodemailerNotificationChannel } from "../email/nodemailer-notification-channel";

const BATCH_SIZE = 5;
const MAX_ATTEMPTS = 8;
const LEASE_MS = 60_000;
const LEASE_RENEW_MS = 20_000;

interface ClaimedDelivery {
  id: number;
  userId: number;
  attemptCount: number;
  generation: number;
  leaseToken: string;
}

export class NotificationDeliveryWorker {
  constructor(
    private readonly recipient: NotificationEmailRecipientPort,
    private readonly channel = new NodemailerNotificationChannel(),
    private readonly client: PrismaClient = prisma,
    private readonly alert: (message: string, fields: unknown) => void = (message, fields) => console.error(message, fields),
  ) {}

  async processBatch(now = new Date()): Promise<{ claimed: number; delivered: number; suppressed: number; dead: number }> {
    if (process.env.NOTIFICATIONS_EMAIL_ENABLED !== "true") return { claimed: 0, delivered: 0, suppressed: 0, dead: 0 };
    const events = await this.claim(now);
    const result = { claimed: events.length, delivered: 0, suppressed: 0, dead: 0 };
    const outcomes = await Promise.all(events.map((event) => this.deliver(event)));
    for (const outcome of outcomes) {
      if (outcome === "DELIVERED") result.delivered += 1;
      if (outcome === "SUPPRESSED") result.suppressed += 1;
      if (outcome === "DEAD") result.dead += 1;
    }
    return result;
  }

  private async claim(now: Date): Promise<ClaimedDelivery[]> {
    return this.client.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<ClaimedDelivery[]>(Prisma.sql`
        WITH ready AS (
          SELECT "id" FROM "NotificationDelivery"
          WHERE ("status" = 'PENDING' AND "nextAttemptAt" <= ${now})
             OR ("status" = 'LEASED' AND "leaseUntil" <= ${now})
          ORDER BY "nextAttemptAt", "createdAt", "id"
          LIMIT ${BATCH_SIZE}
          FOR UPDATE SKIP LOCKED
        )
        UPDATE "NotificationDelivery" delivery
        SET "status" = 'LEASED', "leaseToken" = gen_random_uuid(),
            "leaseUntil" = ${new Date(now.getTime() + LEASE_MS)}, "attemptCount" = delivery."attemptCount" + 1
        FROM ready WHERE delivery."id" = ready."id"
        RETURNING delivery."id", delivery."userId", delivery."attemptCount", delivery."generation", delivery."leaseToken"
      `);
      if (rows.length) {
        const ids = rows.map((row) => row.id);
        await tx.notificationDeliveryAttempt.updateMany({ where: { deliveryId: { in: ids }, outcome: "STARTED", finishedAt: null }, data: { outcome: "ABANDONED", finishedAt: now, errorCode: "LEASE_EXPIRED" } });
        await tx.notificationDeliveryAttempt.createMany({ data: rows.map((row) => ({ deliveryId: row.id, generation: row.generation, attempt: row.attemptCount, outcome: "STARTED" })) });
      }
      return rows;
    });
  }

  private async deliver(delivery: ClaimedDelivery): Promise<"DELIVERED" | "SUPPRESSED" | "RETRIED" | "DEAD"> {
    let lostLease = false;
    const renewal = setInterval(() => {
      void this.client.notificationDelivery.updateMany({
        where: { id: delivery.id, status: "LEASED", leaseToken: delivery.leaseToken, leaseUntil: { gt: new Date() } },
        data: { leaseUntil: new Date(Date.now() + LEASE_MS) },
      }).then((result) => { if (result.count !== 1) lostLease = true; }).catch(() => { lostLease = true; });
    }, LEASE_RENEW_MS);

    try {
      const row = await this.client.notificationDelivery.findUnique({
        where: { id: delivery.id },
        include: { notification: { select: { type: true, title: true, message: true } } },
      });
      if (!row || row.status !== "LEASED" || row.leaseToken !== delivery.leaseToken) return "RETRIED";
      const approvedTypes = new Set((process.env.NOTIFICATION_EMAIL_APPROVED_TYPES ?? "").split(",").map((item) => item.trim()).filter(Boolean));
      const preference = await this.client.notificationPreference.findUnique({
        where: { userId_channel_type: { userId: row.userId, channel: "EMAIL", type: row.notification.type } },
        select: { enabled: true, consentAt: true },
      });
      if (!approvedTypes.has(row.notification.type) || !preference?.enabled || !preference.consentAt) {
        await this.finish(delivery, "SUPPRESSED");
        return "SUPPRESSED";
      }
      const address = await this.recipient.findEmailAddress(row.userId);
      if (!address) {
        await this.finish(delivery, "SUPPRESSED", "EMAIL_RECIPIENT_UNAVAILABLE");
        return "SUPPRESSED";
      }
      // Fence immediately before the external side effect. A timer renewal may have
      // failed while recipient lookup was pending; never start SMTP with a stale lease.
      if (lostLease) throw new Error("NOTIFICATION_DELIVERY_LEASE_FENCED");
      const lease = await this.client.notificationDelivery.updateMany({
        where: { id: delivery.id, status: "LEASED", leaseToken: delivery.leaseToken, leaseUntil: { gt: new Date() } },
        data: { leaseUntil: new Date(Date.now() + LEASE_MS) },
      });
      if (lease.count !== 1 || lostLease) throw new Error("NOTIFICATION_DELIVERY_LEASE_FENCED");
      await this.channel.send({
        to: address,
        subject: row.notification.title,
        text: row.notification.message,
        idempotencyKey: `${row.sourceEventId}:${row.userId}:${row.templateVersion}:${delivery.generation}`,
      });
      await this.finish(delivery, "DELIVERED");
      return "DELIVERED";
    } catch (error) {
      const dead = await this.fail(delivery, error);
      if (dead) this.alert("[Notifications] email delivery reached DLQ", { deliveryId: delivery.id, errorCode: errorCode(error) });
      return dead ? "DEAD" : "RETRIED";
    } finally {
      clearInterval(renewal);
    }
  }

  private async finish(delivery: ClaimedDelivery, status: "DELIVERED" | "SUPPRESSED", errorCodeValue?: string): Promise<void> {
    const now = new Date();
    await this.client.$transaction(async (tx) => {
      const attempt = await tx.notificationDeliveryAttempt.updateMany({ where: { deliveryId: delivery.id, generation: delivery.generation, attempt: delivery.attemptCount, outcome: "STARTED" }, data: { outcome: status, errorCode: errorCodeValue, finishedAt: now } });
      const updated = await tx.notificationDelivery.updateMany({
        where: { id: delivery.id, status: "LEASED", leaseToken: delivery.leaseToken, leaseUntil: { gt: now } },
        data: { status, deliveredAt: status === "DELIVERED" ? now : null, lastErrorCode: errorCodeValue ?? null, leaseToken: null, leaseUntil: null },
      });
      if (attempt.count !== 1 || updated.count !== 1) throw new Error("NOTIFICATION_DELIVERY_LEASE_FENCED");
    });
  }

  private async fail(delivery: ClaimedDelivery, error: unknown): Promise<boolean> {
    const now = new Date();
    const dead = delivery.attemptCount >= MAX_ATTEMPTS;
    const code = errorCode(error);
    const updated = await this.client.$transaction(async (tx) => {
      const attempt = await tx.notificationDeliveryAttempt.updateMany({ where: { deliveryId: delivery.id, generation: delivery.generation, attempt: delivery.attemptCount, outcome: "STARTED" }, data: { outcome: "FAILED", errorCode: code, finishedAt: now } });
      const result = await tx.notificationDelivery.updateMany({
        where: { id: delivery.id, status: "LEASED", leaseToken: delivery.leaseToken, leaseUntil: { gt: now } },
        data: { status: dead ? "DEAD" : "PENDING", nextAttemptAt: new Date(now.getTime() + retryDelay(delivery.attemptCount)), lastErrorCode: code, leaseToken: null, leaseUntil: null },
      });
      return attempt.count === 1 && result.count === 1;
    });
    return dead && updated;
  }
}

function retryDelay(attempt: number): number {
  const cap = Math.min(60 * 60_000, 5_000 * 2 ** Math.max(0, attempt - 1));
  return Math.floor(cap / 2 + Math.random() * cap / 2);
}

function errorCode(error: unknown): string {
  return error instanceof Error ? error.message.slice(0, 120) : "UNKNOWN_EMAIL_DELIVERY_ERROR";
}
