import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import IORedis from "ioredis";
import { PrismaAppointmentOutboxDispatcher } from "@/modules/appointments/infrastructure/prisma/prisma-appointment-outbox-dispatcher";
import { purgeAppointmentOutboxBatch } from "@/modules/appointments/infrastructure/prisma/prisma-appointment-outbox-dispatcher";
import { RedisAppointmentEventPublisher } from "@/modules/appointments/infrastructure/redis/redis-appointment-event-publisher";
import type { OutboxNotificationConsumer } from "@/modules/appointments/application/ports/outbox-notification-consumer.port";
import { assertIsolatedPostgresTestTarget } from "../support/postgres-test-database-guard";
import { assertIsolatedRedisTestTarget } from "@/shared/observability/assert-isolated-redis-test-target";

const databaseUrl = process.env.TEST_DATABASE_URL_PSG;
const allowSharedRedis = process.env.TEST_REDIS_ALLOW_SHARED_INSTANCE === "true";
const redisUrl = process.env.TEST_REDIS_URL ?? (allowSharedRedis ? process.env.REDIS_URL : undefined);
const testNamespace = process.env.TEST_REDIS_NAMESPACE?.trim();
if (!databaseUrl) throw new Error("Se requiere TEST_DATABASE_URL_PSG para Outbox integration.");
if (!redisUrl || (allowSharedRedis && !testNamespace)) throw new Error("Se requiere TEST_REDIS_URL; Redis compartido requiere TEST_REDIS_ALLOW_SHARED_INSTANCE=true y TEST_REDIS_NAMESPACE.");

const testPrisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
const testRedis = new IORedis(redisUrl, { lazyConnect: true, enableOfflineQueue: false, maxRetriesPerRequest: 1 });
const runId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const stream = `test:${testNamespace ?? "isolated"}:appointments:events:${runId}`;
const eventIds: string[] = [];
const aggregates: number[] = [];
let redisConnected = false;
const consumer: OutboxNotificationConsumer = { consume: async () => undefined };

describe.skipIf(process.env.RUN_OUTBOX_INTEGRATION !== "1")("Appointment outbox dispatcher PostgreSQL + Redis integration", () => {
  beforeAll(async () => {
    assertIsolatedPostgresTestTarget({
      url: databaseUrl!,
      expectedHost: process.env.TEST_DATABASE_HOST,
      applicationHost: process.env.APP_DATABASE_HOST_FOR_TEST_GUARD,
    });
    assertIsolatedRedisTestTarget({
      url: redisUrl,
      expectedHost: process.env.TEST_REDIS_HOST,
      applicationHost: process.env.APP_REDIS_HOST_FOR_TEST_GUARD,
      allowSharedInstance: allowSharedRedis,
      testNamespace,
    });
    await testRedis.connect();
    expect(await testRedis.ping()).toBe("PONG");
    redisConnected = true;
    const target = await testPrisma.$queryRaw<Array<{ database: string }>>`SELECT current_database() AS database`;
    if (target[0]?.database !== new URL(databaseUrl!).pathname.slice(1)) {
      throw new Error("Prisma no está conectado a TEST_DATABASE_URL_PSG.");
    }
  });

  afterAll(async () => {
    if (eventIds.length) {
      await testPrisma.outboxAttempt.deleteMany({ where: { eventId: { in: eventIds } } });
      await testPrisma.outboxRedriveAudit.deleteMany({ where: { eventId: { in: eventIds } } });
      await testPrisma.appointmentOutboxEvent.deleteMany({ where: { eventId: { in: eventIds } } });
    }
    if (redisConnected) {
      await testRedis.del(stream);
      await testRedis.quit();
    } else {
      testRedis.disconnect();
    }
    await testPrisma.$disconnect();
  });

  async function createEvent(): Promise<{ id: number; eventId: string; aggregateId: number }> {
    const aggregateId = Math.floor(Math.random() * 1_000_000_000) + 1;
    aggregates.push(aggregateId);
    const event = await testPrisma.appointmentOutboxEvent.create({
      data: {
        aggregateId,
        aggregateVersion: 1,
        eventOrdinal: 0,
        eventType: "TEST_EVENT",
        payload: { testRunId: runId },
      },
      select: { id: true, eventId: true, aggregateId: true },
    });
    eventIds.push(event.eventId);
    return event;
  }

  it("publica con eventId estable y reintenta con historial de intentos", async () => {
    const row = await createEvent();
    let failures = 1;
    const publisher = {
      publish: async (event: Parameters<RedisAppointmentEventPublisher["publish"]>[0]) => {
        if (failures-- > 0) throw new Error("TEST_TRANSIENT_FAILURE");
        await new RedisAppointmentEventPublisher(testRedis, stream).publish(event);
      },
    };
    const dispatcher = new PrismaAppointmentOutboxDispatcher(publisher, consumer, testPrisma, () => 0);
    const now = new Date();
    const first = await dispatcher.dispatchBatch(50, row.id, now);
    expect(first.retried).toBe(1);
    const retryAt = new Date(Date.now() + 5_000);
    const second = await dispatcher.dispatchBatch(50, row.id, retryAt);
    expect(second.delivered).toBe(1);

    const event = await testPrisma.appointmentOutboxEvent.findUniqueOrThrow({ where: { id: row.id } });
    expect(event).toMatchObject({ status: "DELIVERED", attemptCount: 2, deliveryGeneration: 0 });
    const attempts = await testPrisma.outboxAttempt.findMany({ where: { eventId: row.eventId }, orderBy: { attemptNumber: "asc" } });
    expect(attempts.map((attempt) => attempt.outcome)).toEqual(["FAILED", "SUCCEEDED"]);
    const entries = await testRedis.xrange(stream, "-", "+");
    expect(entries).toHaveLength(1);
    expect(entries[0][1]).toContain(row.eventId);
  });

  it("dos dispatchers no publican dos veces el mismo lease", async () => {
    const row = await createEvent();
    let signalPublished!: () => void;
    let release!: () => void;
    const published = new Promise<void>((resolve) => { signalPublished = resolve; });
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let calls = 0;
    const publisher = {
      publish: async (event: Parameters<RedisAppointmentEventPublisher["publish"]>[0]) => {
        calls += 1;
        await new RedisAppointmentEventPublisher(testRedis, stream).publish(event);
        signalPublished();
        await gate;
      },
    };
    const firstDispatcher = new PrismaAppointmentOutboxDispatcher(publisher, consumer, testPrisma);
    const secondDispatcher = new PrismaAppointmentOutboxDispatcher(publisher, consumer, testPrisma);
    const firstRun = firstDispatcher.dispatchBatch(50, row.id);
    await published;
    const secondRun = await secondDispatcher.dispatchBatch(50, row.id);
    release();
    const firstResult = await firstRun;
    expect(secondRun.claimed).toBe(0);
    expect(firstResult.delivered).toBe(1);
    expect(calls).toBe(1);
  });

  it("fencea un worker cuyo lease vence mientras otro toma y entrega el evento", async () => {
    const row = await createEvent();
    let firstEntered!: () => void;
    let releaseFirst!: () => void;
    const entered = new Promise<void>((resolve) => { firstEntered = resolve; });
    const gate = new Promise<void>((resolve) => { releaseFirst = resolve; });
    let calls = 0;
    const publisher = {
      publish: async (event: Parameters<RedisAppointmentEventPublisher["publish"]>[0]) => {
        calls += 1;
        await new RedisAppointmentEventPublisher(testRedis, stream).publish(event);
        if (calls === 1) { firstEntered(); await gate; }
      },
    };
    const firstDispatcher = new PrismaAppointmentOutboxDispatcher(publisher, consumer, testPrisma);
    const takeoverDispatcher = new PrismaAppointmentOutboxDispatcher(publisher, consumer, testPrisma);
    const firstRun = firstDispatcher.dispatchBatch(50, row.id);
    await entered;
    await testPrisma.appointmentOutboxEvent.update({ where: { id: row.id }, data: { leaseUntil: new Date(Date.now() - 1_000) } });
    const takeover = await takeoverDispatcher.dispatchBatch(50, row.id);
    releaseFirst();
    await firstRun;

    expect(takeover.delivered).toBe(1);
    expect(calls).toBe(2);
    const persisted = await testPrisma.appointmentOutboxEvent.findUniqueOrThrow({ where: { id: row.id } });
    expect(persisted).toMatchObject({ status: "DELIVERED", attemptCount: 2 });
    const attempts = await testPrisma.outboxAttempt.findMany({ where: { eventId: row.eventId }, orderBy: { attemptNumber: "asc" } });
    expect(attempts.map(({ outcome }) => outcome)).toEqual(["ABANDONED", "SUCCEEDED"]);
  });

  it("renueva el lease antes de su vencimiento mientras el publisher sigue trabajando", async () => {
    const row = await createEvent();
    let entered!: () => void;
    let release!: () => void;
    const publishing = new Promise<void>((resolve) => { entered = resolve; });
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const dispatcher = new PrismaAppointmentOutboxDispatcher({
      publish: async () => { entered(); await gate; },
    }, consumer, testPrisma, Math.random, undefined, 20);

    try {
      const running = dispatcher.dispatchBatch(50, row.id);
      await publishing;
      const before = await testPrisma.appointmentOutboxEvent.findUniqueOrThrow({ where: { id: row.id }, select: { leaseUntil: true } });
      await new Promise((resolve) => setTimeout(resolve, 100));
      const after = await testPrisma.appointmentOutboxEvent.findUniqueOrThrow({ where: { id: row.id }, select: { leaseUntil: true } });
      expect(after.leaseUntil!.getTime()).toBeGreaterThan(before.leaseUntil!.getTime());
      release();
      expect((await running).delivered).toBe(1);
    } finally {
      release();
    }
  });

  it("envía a DLQ tras diez fallos, alerta y conserva eventId e historial al redrive", async () => {
    const row = await createEvent();
    const alerts: string[] = [];
    const dispatcher = new PrismaAppointmentOutboxDispatcher(
      { publish: async () => { throw new Error("TEST_PERMANENT_FAILURE"); } },
      consumer,
      testPrisma,
      () => 0,
      (message) => alerts.push(message),
    );
    for (let attempt = 0; attempt < 10; attempt += 1) {
      await dispatcher.dispatchBatch(50, row.id, new Date(Date.now() + 3_600_000));
    }
    const dead = await testPrisma.appointmentOutboxEvent.findUniqueOrThrow({ where: { id: row.id } });
    expect(dead).toMatchObject({ status: "DEAD", attemptCount: 10, redriveCount: 0 });
    expect(alerts).toContain("[Outbox] event reached dead-letter queue");
    expect(await testPrisma.outboxAttempt.count({ where: { eventId: row.eventId } })).toBe(10);

    await dispatcher.redriveDeadEvent(row.eventId, {
      actorRef: "integration-test-operator",
      reasonCode: "TEST_APPROVED_REDRIVE",
      reasonText: "Validate bounded redrive and retained identity",
    });
    const redriven = await testPrisma.appointmentOutboxEvent.findUniqueOrThrow({ where: { id: row.id } });
    expect(redriven).toMatchObject({ eventId: row.eventId, status: "PENDING", attemptCount: 0, deliveryGeneration: 1, redriveCount: 1 });
    expect(await testPrisma.outboxRedriveAudit.findFirst({ where: { eventId: row.eventId } })).toMatchObject({
      action: "REDRIVE",
      redriveNumber: 1,
      actorRef: "integration-test-operator",
      reasonCode: "TEST_APPROVED_REDRIVE",
    });

    await testPrisma.appointmentOutboxEvent.update({ where: { id: row.id }, data: { status: "DEAD", redriveCount: 3 } });
    await expect(dispatcher.redriveDeadEvent(row.eventId, {
      actorRef: "integration-test-operator",
      reasonCode: "EXCEEDS_POLICY",
    })).rejects.toThrow("OUTBOX_REDRIVE_LIMIT_REACHED");
    await dispatcher.recordDeadEventDecision(row.eventId, "KEEP_DEAD", {
      actorRef: "integration-test-operator",
      reasonCode: "MAX_REDRIVES_REACHED",
    });
    expect(await testPrisma.outboxRedriveAudit.count({ where: { eventId: row.eventId } })).toBe(2);
  }, 60_000);

  it("no adelanta eventos posteriores del agregado hasta entregar los anteriores", async () => {
    const aggregateId = Math.floor(Math.random() * 1_000_000_000) + 1;
    aggregates.push(aggregateId);
    const first = await testPrisma.appointmentOutboxEvent.create({
      data: { aggregateId, aggregateVersion: 1, eventOrdinal: 0, eventType: "ORDER_FIRST", payload: { testRunId: runId } },
      select: { id: true, eventId: true },
    });
    const second = await testPrisma.appointmentOutboxEvent.create({
      data: { aggregateId, aggregateVersion: 1, eventOrdinal: 1, eventType: "ORDER_SECOND", payload: { testRunId: runId } },
      select: { id: true, eventId: true },
    });
    const third = await testPrisma.appointmentOutboxEvent.create({
      data: { aggregateId, aggregateVersion: 2, eventOrdinal: 0, eventType: "ORDER_THIRD", payload: { testRunId: runId } },
      select: { id: true, eventId: true },
    });
    eventIds.push(first.eventId, second.eventId, third.eventId);
    let failFirst = true;
    const order: string[] = [];
    const dispatcher = new PrismaAppointmentOutboxDispatcher({
      publish: async (event) => {
        order.push(event.eventId);
        if (event.eventId === first.eventId && failFirst) {
          failFirst = false;
          throw new Error("FIRST_EVENT_RETRY");
        }
      },
    }, consumer, testPrisma, () => 0);
    const future = new Date(Date.now() + 120_000);

    await dispatcher.dispatchBatch(50, first.id);
    await testPrisma.appointmentOutboxEvent.update({ where: { id: first.id }, data: { status: "DEAD", deadLetterAt: new Date() } });
    expect((await dispatcher.dispatchBatch(50, second.id)).claimed).toBe(0);
    await expect(dispatcher.dispatchBatch(50, third.id)).resolves.toMatchObject({ claimed: 0 });
    await dispatcher.redriveDeadEvent(first.eventId, {
      actorRef: "integration-test-operator",
      reasonCode: "ORDERING_TEST_REDRIVE",
    });
    await dispatcher.dispatchBatch(50, first.id, future);
    await dispatcher.dispatchBatch(50, second.id, future);
    await dispatcher.dispatchBatch(50, third.id, future);
    expect(order).toEqual([first.eventId, first.eventId, second.eventId, third.eventId]);
  }, 60_000);

  it("cuarentena el evento en DLQ con alerta y permite redrive auditado tras corregir la audiencia", async () => {
    const row = await createEvent();
    let corrected = false;
    const alerts: string[] = [];
    const dispatcher = new PrismaAppointmentOutboxDispatcher(
      { publish: async () => undefined },
      { consume: async () => corrected ? "PROCESSED" : "QUARANTINED" },
      testPrisma,
      () => 0,
      (message) => alerts.push(message),
    );

    await expect(dispatcher.dispatchBatch(50, row.id)).resolves.toMatchObject({ deadLettered: 1 });
    expect(alerts).toContain("[Outbox] notification event quarantined");
    expect(await testPrisma.appointmentOutboxEvent.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({ status: "DEAD", lastErrorCode: "NOTIFICATION_EVENT_QUARANTINED" });

    corrected = true;
    await dispatcher.redriveDeadEvent(row.eventId, { actorRef: "integration-test-operator", reasonCode: "AUDIENCE_CORRECTED" });
    await dispatcher.dispatchBatch(50, row.id);
    expect(await testPrisma.appointmentOutboxEvent.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({ status: "DELIVERED" });
    expect(await testPrisma.outboxRedriveAudit.findFirst({ where: { eventId: row.eventId, reasonCode: "AUDIENCE_CORRECTED" } })).not.toBeNull();
  });

  it("purga eventos entregados/DLQ al vencer retención y borra sus detalles dependientes", async () => {
    const delivered = await createEvent();
    const dead = await createEvent();
    const expired = new Date("2020-01-01T00:00:00.000Z");
    await testPrisma.appointmentOutboxEvent.update({
      where: { id: delivered.id },
      data: { status: "DELIVERED", deliveredAt: expired },
    });
    await testPrisma.appointmentOutboxEvent.update({
      where: { id: dead.id },
      data: { status: "DEAD", deadLetterAt: expired },
    });
    await testPrisma.outboxAttempt.create({
      data: { eventId: delivered.eventId, deliveryGeneration: 0, attemptNumber: 1, outcome: "SUCCEEDED", finishedAt: expired },
    });
    await testPrisma.outboxRedriveAudit.create({
      data: { eventId: dead.eventId, auditSequence: 1, action: "KEEP_DEAD", actorRef: "retention-test", reasonCode: "EXPIRED_FIXTURE" },
    });
    const purged = await purgeAppointmentOutboxBatch(testPrisma, new Date(), 50);
    expect(purged).toBeGreaterThanOrEqual(2);
    expect(await testPrisma.appointmentOutboxEvent.findMany({ where: { eventId: { in: [delivered.eventId, dead.eventId] } } })).toHaveLength(0);
    expect(await testPrisma.outboxAttempt.count({ where: { eventId: delivered.eventId } })).toBe(0);
    expect(await testPrisma.outboxRedriveAudit.count({ where: { eventId: dead.eventId } })).toBe(0);
  });
});
