import { afterAll, beforeAll, describe, expect, it } from "vitest";
import crypto from "crypto";
import { PrismaClient } from "@prisma/client";
import { PrismaIdempotencyRepository } from "@/modules/appointments/infrastructure/prisma/prisma-idempotency-repository";
import { createPrismaTransactionContext, extractPrismaClientFromContext } from "@/shared/database/prisma-transaction-context";
import { PrismaGuestRetentionRepository } from "@/modules/appointments/infrastructure/prisma/prisma-guest-retention-repository";
import { CreateGuestAppointmentUseCase } from "@/modules/appointments/application/use-cases/guest/create-guest-appointment.use-case";
import { PrismaTransactionRunner } from "@/shared/database/prisma-transaction-context";
import { PrismaReservationLock } from "@/modules/appointments/infrastructure/prisma/prisma-reservation-lock";
import { PrismaAppointmentOutbox } from "@/modules/appointments/infrastructure/prisma/prisma-appointment-outbox";
import { validateIdempotencyKey } from "@/modules/appointments/application/use-cases/idempotency/idempotency-key-validator";

const testDatabaseUrl = process.env.TEST_DATABASE_URL_PSG;
function parseTestDatabaseTarget(): { database: string } {
  if (!testDatabaseUrl) throw new Error("PostgreSQL integration requiere TEST_DATABASE_URL_PSG explícita.");
  const url = new URL(testDatabaseUrl);
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") throw new Error("TEST_DATABASE_URL_PSG debe ser una URL PostgreSQL.");
  const databaseName = decodeURIComponent(url.pathname.replace(/^\//, ""));
  const host = url.hostname.toLowerCase();
  const expectedHost = process.env.TEST_DATABASE_HOST?.trim().toLowerCase();
  const applicationHost = process.env.APP_DATABASE_HOST_FOR_TEST_GUARD?.trim().toLowerCase();
  if (expectedHost && host !== expectedHost) throw new Error("TEST_DATABASE_URL_PSG no coincide con TEST_DATABASE_HOST.");
  if (!expectedHost && (!applicationHost || host === applicationHost)) {
    throw new Error("No se puede demostrar el aislamiento: fija TEST_DATABASE_HOST o configura DATABASE_URL_psg de aplicación en tests/setup.ts.");
  }
  const hasTestName = /(^|[-_])(test|testing|tests|ci)([-_]|$)/i.test(databaseName);
  const hasIsolatedNeonProject = host.endsWith(".neon.tech") && !!applicationHost && host !== applicationHost;
  if (!hasTestName && !hasIsolatedNeonProject) {
    throw new Error(`Base PostgreSQL bloqueada para integración: '${databaseName}' no identifica una base de pruebas.`);
  }
  return { database: databaseName };
}

if (!testDatabaseUrl) throw new Error("TEST_DATABASE_URL_PSG no está configurada por tests/setup.ts.");
const testPrisma = new PrismaClient({ datasources: { db: { url: testDatabaseUrl } } });

describe.skipIf(process.env.RUN_POSTGRES_INTEGRATION !== "1")("Guest idempotency PostgreSQL integration", () => {
  const runId = crypto.randomUUID();
  const repo = new PrismaIdempotencyRepository(testPrisma);
  const tenantId = crypto.randomInt(1, 2_000_000_000);
  const operation = "integration-" + runId;
  const key = "integration-key-" + runId;
  const guestIds: number[] = [];
  const appointmentIds: number[] = [];
  const serviceIds: number[] = [];
  const profileIds: number[] = [];
  const userIds: number[] = [];
  const specialtyIds: number[] = [];
  const idempotencyRecords: Array<{ operation: string; keyHash: string }> = [];
  const trackRecord = (recordOperation: string, keyHash: string) => idempotencyRecords.push({ operation: recordOperation, keyHash });
  let safeDatabaseValidated = false;
  beforeAll(async () => {
    const expected = parseTestDatabaseTarget();
    const rows = await testPrisma.$queryRaw<Array<{ database: string }>>`SELECT current_database() AS database`;
    if (rows[0]?.database !== expected.database) {
      throw new Error(`Conexión bloqueada: Prisma está conectado a '${rows[0]?.database}', no a la base de pruebas '${expected.database}'.`);
    }
    safeDatabaseValidated = true;
  });
  afterAll(async () => {
    if (safeDatabaseValidated) {
      if (appointmentIds.length) {
        for (const appointmentId of appointmentIds) {
          await testPrisma.appointmentOutboxEvent.deleteMany({
            where: { payload: { path: ["appointmentId"], equals: appointmentId } },
          });
        }
        await testPrisma.appointment.deleteMany({ where: { id: { in: appointmentIds } } });
      }
      if (idempotencyRecords.length) {
        await testPrisma.guestIdempotencyRecord.deleteMany({
          where: { tenantId, OR: idempotencyRecords.map((record) => ({ operation: record.operation, keyHash: record.keyHash })) },
        });
      }
      if (guestIds.length) {
        await testPrisma.guestRetentionHoldEvent.deleteMany({ where: { guestId: { in: guestIds } } });
        await testPrisma.guestRetention.deleteMany({ where: { guestId: { in: guestIds } } });
        await testPrisma.guestClient.deleteMany({ where: { id: { in: guestIds } } });
      }
      if (serviceIds.length) await testPrisma.service.deleteMany({ where: { id: { in: serviceIds } } });
      if (specialtyIds.length) await testPrisma.specialty.deleteMany({ where: { id: { in: specialtyIds } } });
      if (profileIds.length) await testPrisma.professionalProfile.deleteMany({ where: { id: { in: profileIds } } });
      if (userIds.length) await testPrisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    await testPrisma.$disconnect();
  });

  it("serializes concurrent claims to one PostgreSQL winner", async () => {
    trackRecord(operation, key);
    const outcomes = await Promise.all([
      repo.claimOrTakeoverKey({ tenantId, operation, keyHash: key, payloadHash: "a", payloadHashKeyVersion: 1 }),
      repo.claimOrTakeoverKey({ tenantId, operation, keyHash: key, payloadHash: "b", payloadHashKeyVersion: 1 }),
    ]);
    expect(outcomes.filter((x) => x.outcome === "ACQUIRED")).toHaveLength(1);
    expect(outcomes.filter((x) => x.outcome === "CONFLICT")).toHaveLength(1);
    expect(await repo.findCommitted(tenantId, operation, key)).toMatchObject({ state: "PROCESSING" });
  });

  it("rolls back a claim so a waiter can acquire it", async () => {
    const rollbackKey = key + "-rollback";
    trackRecord(operation, rollbackKey);
    await expect(testPrisma.$transaction(async (tx) => {
      const result = await repo.claimOrTakeoverKey({ tenantId, operation, keyHash: rollbackKey, payloadHash: "a", payloadHashKeyVersion: 1 }, createPrismaTransactionContext(tx));
      expect(result.outcome).toBe("ACQUIRED");
      throw new Error("force rollback");
    })).rejects.toThrow("force rollback");
    expect((await repo.claimOrTakeoverKey({ tenantId, operation, keyHash: rollbackKey, payloadHash: "b", payloadHashKeyVersion: 1 })).outcome).toBe("ACQUIRED");
  });

  it("rolls back the real guest booking claim when booking returns null", async () => {
    const rawKey = Buffer.from(crypto.randomBytes(32)).toString("base64url");
    trackRecord("create-guest", validateIdempotencyKey(rawKey).keyHash);
    const useCase = new CreateGuestAppointmentUseCase(
      { consume: async () => ({ allowed: true, remaining: 4 }) },
      repo,
      {} as never,
      { book: async () => null },
      new PrismaTransactionRunner(testPrisma),
      { lockForBooking: async () => {} },
      new PrismaAppointmentOutbox(),
    );
    const result = await useCase.execute({
      tenantId,
      ip: "127.0.0.1",
      idempotencyKeyHeader: rawKey,
      data: { professionalProfileId: 1, serviceId: 1, date: "2026-12-01", startMin: 600, guestName: "Rollback test" },
    });
    expect(result).toBeNull();
    const keyHash = crypto.createHash("sha256").update(rawKey).digest("hex");
    expect(await repo.findCommitted(tenantId, "create-guest", keyHash)).toBeNull();
  });

  it("creates one real appointment for concurrent same-key requests, replays minimally, and rejects changed payload", async () => {
    const user = await testPrisma.user.create({ data: { email: "guest-flow-" + Date.now() + "@test.invalid", password: "test", role: "PROFESSIONAL" } });
    userIds.push(user.id);
    const profile = await testPrisma.professionalProfile.create({ data: { userId: user.id, name: "Guest flow", description: "Integration fixture" } });
    profileIds.push(profile.id);
    const specialty = await testPrisma.specialty.create({ data: { name: "Guest flow " + Date.now() } });
    specialtyIds.push(specialty.id);
    const service = await testPrisma.service.create({ data: { name: "Guest flow service", description: "Fixture", durationMin: 30, price: 100, profileId: profile.id, specialtyId: specialty.id } });
    serviceIds.push(service.id);

    const flowKey = Buffer.from(crypto.randomBytes(32)).toString("base64url");
    trackRecord("create-guest", validateIdempotencyKey(flowKey).keyHash);
    const bookingUseCase = new CreateGuestAppointmentUseCase(
      { consume: async () => ({ allowed: true, remaining: 4 }) },
      repo,
      new PrismaGuestRetentionRepository(testPrisma),
      {
        book: async (_tenant, data, tx) => {
          if (!tx) throw new Error("Transaction context required");
          const db = extractPrismaClientFromContext(tx);
          const guest = await db.guestClient.create({ data: { name: data.guestName, email: data.guestEmail ?? null, phone: data.guestPhone ?? null } });
          guestIds.push(guest.id);
          const start = new Date("2026-12-01T10:00:00.000Z");
          const end = new Date("2026-12-01T10:30:00.000Z");
          const appointment = await db.appointment.create({
            data: { guestId: guest.id, serviceId: service.id, professionalProfileId: profile.id, date: new Date("2026-12-01T00:00:00.000Z"), startMin: 600, endMin: 630, timeZone: "UTC", startsAt: start, endsAt: end },
          });
          appointmentIds.push(appointment.id);
          return {
            guestId: guest.id,
            endsAt: end,
            appointment: { id: appointment.id, date: appointment.date.toISOString(), startMin: 600, endMin: 630, status: "PENDING", snapshotStatus: "VERIFIED", service: { id: service.id, name: service.name, description: service.description, durationMin: 30, price: "100.00", currency: "MXN", valueSource: "HISTORICAL_SNAPSHOT" }, professional: { id: profile.id, name: profile.name, user: { id: user.id, email: user.email } }, client: null },
          };
        },
      },
      new PrismaTransactionRunner(testPrisma),
      new PrismaReservationLock(),
      new PrismaAppointmentOutbox(),
    );
    const request = { tenantId, ip: "integration", idempotencyKeyHeader: flowKey, data: { professionalProfileId: profile.id, serviceId: service.id, date: "2026-12-01", startMin: 600, guestName: "Integration Guest", guestEmail: "guest-flow@test.invalid" } };
    const [first, second] = await Promise.all([bookingUseCase.execute(request), bookingUseCase.execute(request)]);
    if (!first || !second) throw new Error("Expected reservation and replay outcomes");
    expect([first.type, second.type].sort()).toEqual(["CREATED", "REPLAY"]);
    const created = first.type === "CREATED" ? first : second;
    const replay = first.type === "REPLAY" ? first : second;
    if (created.type !== "CREATED" || replay.type !== "REPLAY") throw new Error("Unexpected idempotency outcome");
    expect(replay).toEqual({ type: "REPLAY", appointmentId: created.appointment.id });
    expect(await testPrisma.appointment.count({ where: { id: replay.appointmentId } })).toBe(1);
    const conflict = await bookingUseCase.execute({ ...request, data: { ...request.data, guestName: "Different Guest" } }).then(() => null, (error) => error);
    expect(conflict).toBeTruthy();
    expect(String(conflict.message)).not.toContain("Different Guest");
    expect(String(conflict.message)).not.toContain("guest-flow@test.invalid");
    expect(await testPrisma.appointment.count({ where: { professionalProfileId: profile.id } })).toBe(1);
  });

  it("takes over an expired row and replaces its versioned hash", async () => {
    const takeoverKey = key + "-takeover";
    trackRecord(operation, takeoverKey);
    expect((await repo.claimOrTakeoverKey({ tenantId, operation, keyHash: takeoverKey, payloadHash: "old", payloadHashKeyVersion: 1, ttlHours: -1 })).outcome).toBe("ACQUIRED");
    expect((await repo.claimOrTakeoverKey({ tenantId, operation, keyHash: takeoverKey, payloadHash: "new", payloadHashKeyVersion: 2 })).outcome).toBe("ACQUIRED");
    expect(await repo.findCommitted(tenantId, operation, takeoverKey)).toMatchObject({ payloadHash: "new", payloadHashKeyVersion: 2, state: "PROCESSING", appointmentId: null });
  });

  it("rolls back takeover fields when the transaction aborts", async () => {
    const rollbackTakeoverKey = key + "-takeover-rollback";
    trackRecord(operation, rollbackTakeoverKey);
    await repo.claimOrTakeoverKey({ tenantId, operation, keyHash: rollbackTakeoverKey, payloadHash: "original", payloadHashKeyVersion: 1, ttlHours: -1 });
    await expect(testPrisma.$transaction(async (tx) => {
      const result = await repo.claimOrTakeoverKey({ tenantId, operation, keyHash: rollbackTakeoverKey, payloadHash: "uncommitted", payloadHashKeyVersion: 2 }, createPrismaTransactionContext(tx));
      expect(result.outcome).toBe("ACQUIRED");
      throw new Error("abort takeover");
    })).rejects.toThrow("abort takeover");
    expect(await repo.findCommitted(tenantId, operation, rollbackTakeoverKey)).toMatchObject({ payloadHash: "original", payloadHashKeyVersion: 1, state: "PROCESSING", appointmentId: null });
    expect((await repo.claimOrTakeoverKey({ tenantId, operation, keyHash: rollbackTakeoverKey, payloadHash: "committed", payloadHashKeyVersion: 2 })).outcome).toBe("ACQUIRED");
  });

  it("serializes HOLD against anonymization so held PII is never anonymized", async () => {
    const guest = await testPrisma.guestClient.create({ data: { name: "Guest race", email: "guest-race@test.invalid", phone: "5550000" } });
    guestIds.push(guest.id);
    await testPrisma.guestRetention.create({
      data: {
        guestId: guest.id,
        eligibleAt: new Date(Date.now() - 60_000),
        status: "LEASED",
        leaseToken: "lease-race",
        leaseUntil: new Date(Date.now() + 60_000),
      },
    });
    const retention = new PrismaGuestRetentionRepository(testPrisma);
    const holdId = "integration-hold-" + Date.now();
    const outcomes = await Promise.allSettled([
      retention.addHoldEvent({ holdId, guestId: guest.id, action: "HOLD", actorRef: "test", reasonCode: "race" }),
      retention.anonymizeGuestIfEligible(guest.id, "lease-race"),
    ]);
    const [freshGuest, hold, record] = await Promise.all([
      testPrisma.guestClient.findUniqueOrThrow({ where: { id: guest.id } }),
      testPrisma.guestRetentionHoldEvent.findFirst({ where: { guestId: guest.id, holdId, action: "HOLD" } }),
      testPrisma.guestRetention.findUniqueOrThrow({ where: { guestId: guest.id } }),
    ]);
    expect(outcomes.some((outcome) => outcome.status === "fulfilled")).toBe(true);
    if (hold) {
      expect(freshGuest.name).toBe("Guest race");
      expect(freshGuest.email).toBe("guest-race@test.invalid");
      expect(record.status).not.toBe("ANONYMIZED");
    } else {
      expect(record.status).toBe("ANONYMIZED");
      expect(freshGuest.email).toBeNull();
    }
  });
});
