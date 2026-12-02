import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { assertIsolatedPostgresTestTarget } from "../support/postgres-test-database-guard";
import { NotificationProducerOutboxWorker } from "@/modules/notifications/infrastructure/prisma/notification-producer-outbox-worker";
import { NotificationService } from "@/modules/notifications/notifications.service";
import { NotificationDeliveryWorker } from "@/modules/notifications/infrastructure/prisma/notification-delivery-worker";

const databaseUrl = process.env.TEST_DATABASE_URL_PSG;
const enabled = process.env.RUN_NOTIFICATION_INTEGRATION === "1" && !!databaseUrl;
const testPrisma = new PrismaClient({ datasources: { db: { url: databaseUrl ?? "postgresql://disabled:disabled@localhost:5432/disabled_test" } } });
const email = `notifications-retention-${Date.now()}@example.invalid`;
const userIds: number[] = [];
const eventIds: string[] = [];

describe.skipIf(!enabled)("NotificationDelivery referential integrity and retention", () => {
  beforeAll(async () => {
    assertIsolatedPostgresTestTarget({ url: databaseUrl!, expectedHost: process.env.TEST_DATABASE_HOST, applicationHost: process.env.APP_DATABASE_HOST_FOR_TEST_GUARD });
    const target = await testPrisma.$queryRaw<Array<{ database: string }>>`SELECT current_database() AS database`;
    if (target[0]?.database !== new URL(databaseUrl!).pathname.slice(1)) throw new Error("Prisma no está conectado a TEST_DATABASE_URL_PSG.");
  });

  afterAll(async () => {
    if (eventIds.length) {
      await testPrisma.notificationRedriveAudit.deleteMany({ where: { targetId: { in: eventIds } } });
      await testPrisma.notificationEventInbox.deleteMany({ where: { eventId: { in: eventIds } } });
      await testPrisma.notificationProducerEvent.deleteMany({ where: { eventId: { in: eventIds } } });
    }
    if (userIds.length) await testPrisma.user.deleteMany({ where: { id: { in: userIds } } });
    await testPrisma.$disconnect();
  });

  it("rechaza entregas huérfanas y elimina intentos al expirar la notificación padre", async () => {
    const user = await testPrisma.user.create({ data: { email, password: "integration-test" }, select: { id: true } });
    userIds.push(user.id);
    const notification = await testPrisma.notification.create({
      data: { userId: user.id, type: "WELCOME", title: "fixture", message: "fixture" },
      select: { id: true },
    });

    await expect(testPrisma.notificationDelivery.create({
      data: { sourceEventId: crypto.randomUUID(), userId: user.id, notificationId: notification.id + 1_000_000, channel: "EMAIL", template: "welcome" },
    })).rejects.toMatchObject({ code: "P2003" });

    const delivery = await testPrisma.notificationDelivery.create({
      data: { sourceEventId: crypto.randomUUID(), userId: user.id, notificationId: notification.id, channel: "EMAIL", template: "welcome" },
      select: { id: true },
    });
    await testPrisma.notificationDeliveryAttempt.create({ data: { deliveryId: delivery.id, attempt: 1, outcome: "SUPPRESSED" } });
    await testPrisma.notification.delete({ where: { id: notification.id } });

    expect(await testPrisma.notificationDelivery.count({ where: { id: delivery.id } })).toBe(0);
    expect(await testPrisma.notificationDeliveryAttempt.count({ where: { deliveryId: delivery.id } })).toBe(0);
  });

  it("procesa idempotentemente el outbox producer y permite recuperar cuarentena con redrive auditado", async () => {
    const user = await testPrisma.user.create({ data: { email: `notifications-outbox-${Date.now()}@example.invalid`, password: "integration-test" }, select: { id: true } });
    userIds.push(user.id);
    const event = await testPrisma.notificationProducerEvent.create({
      data: {
        eventType: "NOTIFICATION_REQUESTED",
        audienceScope: "TENANT",
        tenantIdSnapshot: null,
        payload: { recipientUserId: user.id, appointmentId: null, type: "WELCOME", title: "Bienvenido", message: "Aviso de prueba" },
      },
      select: { eventId: true, id: true },
    });
    eventIds.push(event.eventId);
    const alerts: string[] = [];
    const worker = new NotificationProducerOutboxWorker(testPrisma, (message) => alerts.push(message));

    await expect(worker.processBatch()).resolves.toMatchObject({ dead: 1 });
    expect(alerts).toContain("[Notifications] producer event reached DLQ");
    expect(await testPrisma.notificationEventInbox.findUniqueOrThrow({ where: { consumerName_eventId: { consumerName: "notifications-producer-outbox-v2", eventId: event.eventId } } })).toMatchObject({ status: "QUARANTINED" });

    await testPrisma.notificationProducerEvent.update({ where: { id: event.id }, data: { audienceScope: "PERSONAL", tenantIdSnapshot: null } });
    await NotificationService.redriveProducerEvent(event.eventId, "integration-admin", "AUDIENCE_FIXED");
    await expect(worker.processBatch()).resolves.toMatchObject({ delivered: 1 });
    await expect(worker.processBatch()).resolves.toMatchObject({ claimed: 0 });

    expect(await testPrisma.notificationEventInbox.findUniqueOrThrow({ where: { consumerName_eventId: { consumerName: "notifications-producer-outbox-v2", eventId: event.eventId } } })).toMatchObject({ status: "PROCESSED", errorCode: null });
    expect(await testPrisma.notification.count({ where: { sourceEventId: event.eventId, userId: user.id } })).toBe(1);
    expect(await testPrisma.notificationRedriveAudit.findFirst({ where: { targetType: "PRODUCER_EVENT", targetId: event.eventId, reasonCode: "AUDIENCE_FIXED" } })).not.toBeNull();
  });

  it("reintenta email hasta DLQ y redrivea con consentimiento/allowlist y auditoría", async () => {
    const email = `notifications-delivery-${Date.now()}@example.invalid`;
    const user = await testPrisma.user.create({ data: { email, password: "integration-test" }, select: { id: true } });
    userIds.push(user.id);
    const sourceEventId = crypto.randomUUID();
    const notification = await testPrisma.notification.create({ data: { userId: user.id, sourceEventId, type: "WELCOME", title: "Bienvenido", message: "Aviso seguro" }, select: { id: true } });
    await testPrisma.notificationPreference.create({ data: { userId: user.id, channel: "EMAIL", type: "WELCOME", enabled: true, consentAt: new Date() } });
    const delivery = await testPrisma.notificationDelivery.create({ data: { sourceEventId, userId: user.id, notificationId: notification.id, channel: "EMAIL", template: "WELCOME" }, select: { id: true } });
    const previousEnabled = process.env.NOTIFICATIONS_EMAIL_ENABLED;
    const previousApprovedTypes = process.env.NOTIFICATION_EMAIL_APPROVED_TYPES;
    process.env.NOTIFICATIONS_EMAIL_ENABLED = "true";
    process.env.NOTIFICATION_EMAIL_APPROVED_TYPES = "WELCOME";
    let sends = 0;
    const alerts: string[] = [];
    const worker = new NotificationDeliveryWorker(
      { findEmailAddress: async () => email },
      { send: async () => { sends += 1; if (sends <= 8) throw new Error("SMTP_TRANSIENT_TEST_FAILURE"); } },
      testPrisma,
      (message) => alerts.push(message),
    );

    try {
      for (let attempt = 1; attempt <= 8; attempt += 1) {
        await expect(worker.processBatch()).resolves.toMatchObject({ claimed: 1, dead: attempt === 8 ? 1 : 0 });
        if (attempt < 8) await testPrisma.notificationDelivery.update({ where: { id: delivery.id }, data: { nextAttemptAt: new Date(Date.now() - 1_000) } });
      }
      expect(alerts).toContain("[Notifications] email delivery reached DLQ");
      expect(await testPrisma.notificationDelivery.findUniqueOrThrow({ where: { id: delivery.id } })).toMatchObject({ status: "DEAD", attemptCount: 8, generation: 0 });

      await NotificationService.redriveDelivery(delivery.id, "integration-admin", "SMTP_RECOVERED");
      await expect(worker.processBatch()).resolves.toMatchObject({ delivered: 1 });
      expect(await testPrisma.notificationDelivery.findUniqueOrThrow({ where: { id: delivery.id } })).toMatchObject({ status: "DELIVERED", attemptCount: 1, generation: 1 });
      expect(await testPrisma.notificationRedriveAudit.findFirst({ where: { targetType: "EMAIL_DELIVERY", targetId: String(delivery.id), reasonCode: "SMTP_RECOVERED" } })).not.toBeNull();
      expect(sends).toBe(9);
    } finally {
      if (previousEnabled === undefined) delete process.env.NOTIFICATIONS_EMAIL_ENABLED;
      else process.env.NOTIFICATIONS_EMAIL_ENABLED = previousEnabled;
      if (previousApprovedTypes === undefined) delete process.env.NOTIFICATION_EMAIL_APPROVED_TYPES;
      else process.env.NOTIFICATION_EMAIL_APPROVED_TYPES = previousApprovedTypes;
    }
  }, 60_000);
});
