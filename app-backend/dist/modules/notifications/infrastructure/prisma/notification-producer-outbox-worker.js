"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.NotificationProducerOutboxWorker = void 0;
const client_1 = require("@prisma/client");
const prisma_1 = __importDefault(require("../../../../src/shared/database/prisma"));
const notification_email_delivery_enqueuer_1 = require("./notification-email-delivery-enqueuer");
const CONSUMER = "notifications-producer-outbox-v2";
const BATCH_SIZE = 50;
const LEASE_MS = 60000;
const MAX_ATTEMPTS = 8;
function parsePayload(value) {
    if (!value || typeof value !== "object" || Array.isArray(value))
        return null;
    const payload = value;
    if (!Number.isSafeInteger(payload.recipientUserId) || typeof payload.title !== "string" || typeof payload.message !== "string")
        return null;
    if (payload.appointmentId !== null && !Number.isSafeInteger(payload.appointmentId))
        return null;
    if (typeof payload.type !== "string" || !Object.values(client_1.NotificationType).includes(payload.type))
        return null;
    if (payload.title.length > 180 || payload.message.length > 2000)
        return null;
    return payload;
}
function validAudience(event) {
    if (event.eventVersion !== 2)
        return false;
    if (event.audienceScope === "TENANT")
        return typeof event.tenantIdSnapshot === "number" && Number.isSafeInteger(event.tenantIdSnapshot);
    return (event.audienceScope === "PERSONAL" || event.audienceScope === "GLOBAL") && event.tenantIdSnapshot === null;
}
function retryDelay(attempt) {
    const cap = Math.min(60 * 60000, 5000 * 2 ** Math.max(0, attempt - 1));
    return Math.floor(cap / 2 + Math.random() * cap / 2);
}
class NotificationProducerOutboxWorker {
    constructor(client = prisma_1.default, alert = (message, fields) => console.error(message, fields)) {
        this.client = client;
        this.alert = alert;
    }
    async processBatch(batchSize = BATCH_SIZE, now = new Date()) {
        if (!Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > BATCH_SIZE)
            throw new RangeError("Invalid Notifications outbox batch size");
        const events = await this.claim(batchSize, now);
        const result = { claimed: events.length, delivered: 0, dead: 0 };
        for (const event of events) {
            try {
                const outcome = await this.process(event);
                if (outcome === "DELIVERED")
                    result.delivered += 1;
                if (outcome === "DEAD") {
                    result.dead += 1;
                    this.alert("[Notifications] producer event reached DLQ", { eventId: event.eventId, errorCode: "INVALID_NOTIFICATION_EVENT" });
                }
            }
            catch (error) {
                const dead = await this.recordFailure(event, error);
                if (dead) {
                    result.dead += 1;
                    this.alert("[Notifications] producer event reached DLQ", { eventId: event.eventId, errorCode: errorCode(error) });
                }
            }
        }
        return result;
    }
    async claim(batchSize, now) {
        return this.client.$transaction(async (tx) => tx.$queryRaw(client_1.Prisma.sql `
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
    async process(event) {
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
                if (notification)
                    await (0, notification_email_delivery_enqueuer_1.enqueueApprovedEmailDelivery)(tx, { sourceEventId: event.eventId, userId: payload.recipientUserId, notificationId: notification.id, type: payload.type });
            }
            const done = await tx.notificationProducerEvent.updateMany({
                where: { id: event.id, status: "LEASED", leaseToken: event.leaseToken },
                data: { status: "DELIVERED", deliveredAt: new Date(), leaseToken: null, leaseUntil: null, lastErrorCode: null },
            });
            if (done.count !== 1)
                throw new Error("NOTIFICATION_OUTBOX_LEASE_FENCED");
            return "DELIVERED";
        });
    }
    async recordFailure(event, error) {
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
exports.NotificationProducerOutboxWorker = NotificationProducerOutboxWorker;
function errorCode(error) {
    return error instanceof Error ? error.message.slice(0, 120) : "UNKNOWN_NOTIFICATION_OUTBOX_ERROR";
}
