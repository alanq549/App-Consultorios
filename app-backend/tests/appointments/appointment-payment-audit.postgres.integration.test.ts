import { afterAll, beforeAll, describe, expect, it } from "vitest";
import crypto from "node:crypto";
import express from "express";
import request from "supertest";
import { Prisma, PrismaClient } from "@prisma/client";
import { createPrismaTransactionContext, PrismaTransactionRunner } from "@/shared/database/prisma-transaction-context";
import type { TransactionContext, TransactionRunner } from "@/shared/database/prisma-transaction-context";
import { PrismaAppointmentPaymentRepository } from "@/modules/appointments/infrastructure/prisma/prisma-appointment-payment-repository";
import { UpdateAppointmentPaymentUseCase } from "@/modules/appointments/application/use-cases/lifecycle/update-appointment-payment.use-case";
import { ReadAppointmentPaymentAuditUseCase } from "@/modules/appointments/application/use-cases/reads/read-appointment-payment-audit.use-case";
import { AppointmentsController } from "@/modules/appointments/appointments.controller";
import { authMiddleware } from "@/middlewares/auth.middleware";
import { errorHandler } from "@/shared/http/errorHandler";
import { JwtAccessTokenService } from "@/modules/identity/infrastructure/jwt-access-token-service";
import { assertIsolatedPostgresTestTarget } from "../support/postgres-test-database-guard";

const testUrl = process.env.TEST_DATABASE_URL_PSG;
if (!testUrl) throw new Error("PostgreSQL integration requiere TEST_DATABASE_URL_PSG.");
const testPrisma = new PrismaClient({ datasources: { db: { url: testUrl } } });
const rollbackMarker = "__ROLLBACK_PAYMENT_AUDIT_FIXTURE__";
const httpApp = express();
httpApp.get("/api/appointments/:id/payment-audit", authMiddleware, AppointmentsController.paymentAudit);
httpApp.use(errorHandler);
const paymentRepository = new PrismaAppointmentPaymentRepository();

describe.skipIf(process.env.RUN_POSTGRES_INTEGRATION !== "1")("Appointment payment audit PostgreSQL integration", () => {
  beforeAll(async () => {
    const expected = assertIsolatedPostgresTestTarget({
      url: testUrl!,
      expectedHost: process.env.TEST_DATABASE_HOST,
      applicationHost: process.env.APP_DATABASE_HOST_FOR_TEST_GUARD,
    });
    const rows = await testPrisma.$queryRaw<Array<{ database: string }>>`SELECT current_database() AS database`;
    if (rows[0]?.database !== expected.databaseName) throw new Error("Prisma no está conectado a la base PostgreSQL de pruebas fijada.");
  });

  afterAll(async () => testPrisma.$disconnect());

  async function createCommittedFixture() {
    const suffix = crypto.randomUUID();
    const owner = await testPrisma.user.create({ data: { email: `payment-race-owner-${suffix}@test.invalid`, password: "test", role: "PROFESSIONAL" } });
    const profile = await testPrisma.professionalProfile.create({ data: { userId: owner.id, name: "Payment concurrency fixture", description: "Disposable integration fixture" } });
    const clientUser = await testPrisma.user.create({ data: { email: `payment-race-client-${suffix}@test.invalid`, password: "test", role: "CLIENT" } });
    const client = await testPrisma.clientProfile.create({ data: { userId: clientUser.id, name: "Payment concurrency fixture" } });
    const specialty = await testPrisma.specialty.create({ data: { name: `Payment race ${suffix}` } });
    const service = await testPrisma.service.create({ data: { name: `Payment race ${suffix}`, description: "Disposable integration fixture", durationMin: 30, price: 100, profileId: profile.id, specialtyId: specialty.id } });
    const appointment = await testPrisma.appointment.create({ data: {
      clientProfileId: client.id,
      professionalProfileId: profile.id,
      serviceId: service.id,
      date: new Date("2031-01-01T00:00:00.000Z"),
      startMin: 600,
      endMin: 630,
      startsAt: new Date("2031-01-01T10:00:00.000Z"),
      endsAt: new Date("2031-01-01T10:30:00.000Z"),
      notes: `Disposable payment concurrency fixture ${suffix}`,
    } });
    // This row intentionally remains in the disposable test DB: append-only audit rows and their
    // appointment FK must not be deleted as test cleanup. The DB guard requires a test-named DB.
    return { appointmentId: appointment.id, ownerUserId: owner.id };
  }

  async function inRollbackFixture(work: (fixture: {
    appointmentId: number;
    ownerUserId: number;
    runner: TransactionRunner;
    tx: Prisma.TransactionClient;
  }) => Promise<void>) {
    try {
      await testPrisma.$transaction(async (tx) => {
        const suffix = crypto.randomUUID();
        const owner = await tx.user.create({ data: { email: `payment-owner-${suffix}@test.invalid`, password: "test", role: "PROFESSIONAL" } });
        const profile = await tx.professionalProfile.create({ data: { userId: owner.id, name: "Payment audit fixture", description: "Integration fixture" } });
        const clientUser = await tx.user.create({ data: { email: `payment-client-${suffix}@test.invalid`, password: "test", role: "CLIENT" } });
        const client = await tx.clientProfile.create({ data: { userId: clientUser.id, name: "Payment audit client" } });
        const specialty = await tx.specialty.create({ data: { name: `Payment audit ${suffix}` } });
        const service = await tx.service.create({ data: { name: `Payment fixture ${suffix}`, description: "Integration fixture", durationMin: 30, price: 100, profileId: profile.id, specialtyId: specialty.id } });
        const appointment = await tx.appointment.create({ data: {
          clientProfileId: client.id,
          professionalProfileId: profile.id,
          serviceId: service.id,
          date: new Date("2031-01-01T00:00:00.000Z"),
          startMin: 600,
          endMin: 630,
          startsAt: new Date("2031-01-01T10:00:00.000Z"),
          endsAt: new Date("2031-01-01T10:30:00.000Z"),
        } });
        const context: TransactionContext = createPrismaTransactionContext(tx);
        const runner: TransactionRunner = { run: (callback) => callback(context) };
        await work({ appointmentId: appointment.id, ownerUserId: owner.id, runner, tx });
        throw new Error(rollbackMarker);
      });
    } catch (error) {
      if (!(error instanceof Error) || error.message !== rollbackMarker) throw error;
    }
  }

  it("commits payment state with one append-only audit event, replays commandId, and rolls the pair back together", async () => {
    const commandId = crypto.randomUUID();
    await inRollbackFixture(async ({ appointmentId, ownerUserId, runner, tx }) => {
      const input = { status: "CONFIRMED" as const, reasonCode: "MANUAL_PAYMENT_RECEIVED", commandId };
      const update = new UpdateAppointmentPaymentUseCase(runner, paymentRepository);
      expect(await update.execute({ userId: ownerUserId, appointmentId, ...input })).toEqual({ payment: "CONFIRMED", replayed: false });
      expect(await update.execute({ userId: ownerUserId, appointmentId, ...input })).toEqual({ payment: "CONFIRMED", replayed: true });
      expect(await tx.appointment.findUnique({ where: { id: appointmentId }, select: { payment: true } })).toEqual({ payment: "CONFIRMED" });
      expect(await tx.appointmentPaymentTransition.count({ where: { appointmentId, action: "TRANSITION" } })).toBe(1);
    });
    expect(await testPrisma.appointmentPaymentTransition.findFirst({ where: { commandId } })).toBeNull();
  });

  it("allows only one compare-and-set winner for concurrent payment commands", async () => {
    const { appointmentId, ownerUserId } = await createCommittedFixture();
    let arrivals = 0;
    let releaseBothReads!: () => void;
    const bothReadInitialState = new Promise<void>((resolve) => { releaseBothReads = resolve; });
    const afterReadBeforeCompareAndSet = async () => {
      arrivals += 1;
      if (arrivals === 2) releaseBothReads();
      await bothReadInitialState;
    };
    const hooks = { afterReadBeforeCompareAndSet };
    const runner = new PrismaTransactionRunner(testPrisma);
    const update = new UpdateAppointmentPaymentUseCase(runner, paymentRepository, hooks);
    const outcomes = await Promise.allSettled([
      update.execute({ userId: ownerUserId, appointmentId, status: "CONFIRMED", reasonCode: "MANUAL_PAYMENT_RECEIVED", commandId: crypto.randomUUID() }),
      update.execute({ userId: ownerUserId, appointmentId, status: "FAILED", reasonCode: "PAYMENT_ATTEMPT_FAILED", commandId: crypto.randomUUID() }),
    ]);
    expect(arrivals).toBe(2);
    const winners = outcomes.filter((outcome) => outcome.status === "fulfilled");
    expect(winners).toHaveLength(1);
    expect(outcomes.filter((outcome) => outcome.status === "rejected")).toHaveLength(1);

    // Read using a fresh transaction after both independent transactions have committed.
    const persisted = await testPrisma.appointment.findUnique({ where: { id: appointmentId }, select: { payment: true } });
    const audit = await testPrisma.appointmentPaymentTransition.findMany({ where: { appointmentId, action: "TRANSITION" } });
    expect(persisted?.payment).toBe((winners[0] as PromiseFulfilledResult<{ payment: string; replayed: boolean }>).value.payment);
    expect(audit).toHaveLength(1);
    expect(audit[0].toStatus).toBe(persisted?.payment);
  });

  it("rejects TRUNCATE at the database boundary", async () => {
    await inRollbackFixture(async ({ appointmentId, ownerUserId, runner, tx }) => {
      await new UpdateAppointmentPaymentUseCase(runner, paymentRepository).execute({ userId: ownerUserId, appointmentId,
        status: "CONFIRMED",
        reasonCode: "MANUAL_PAYMENT_RECEIVED",
        commandId: crypto.randomUUID(),
      });
      await tx.$executeRawUnsafe("SAVEPOINT payment_audit_truncate_guard");
      await expect(tx.$executeRawUnsafe('TRUNCATE TABLE "AppointmentPaymentTransition"')).rejects.toThrow("append-only");
      await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT payment_audit_truncate_guard");
      expect(await tx.appointmentPaymentTransition.count({ where: { appointmentId } })).toBe(1);
    });
  });

  it("audits successful capability reads, paginates transitions, and excludes READ entries from the response", async () => {
    const previous = process.env.APPOINTMENT_PAYMENT_AUDIT_READ_USER_IDS;
    try {
      await inRollbackFixture(async ({ appointmentId, ownerUserId, runner, tx }) => {
        const reader = ownerUserId + 1_000_000_000;
        process.env.APPOINTMENT_PAYMENT_AUDIT_READ_USER_IDS = String(reader);
        const update = new UpdateAppointmentPaymentUseCase(runner, paymentRepository);
        const auditUseCase = new ReadAppointmentPaymentAuditUseCase(runner, paymentRepository, [reader]);
        await update.execute({ userId: ownerUserId, appointmentId, status: "FAILED", reasonCode: "PAYMENT_ATTEMPT_FAILED", commandId: crypto.randomUUID() });
        await update.execute({ userId: ownerUserId, appointmentId, status: "CONFIRMED", reasonCode: "LATE_PAYMENT_RECEIVED", commandId: crypto.randomUUID() });
        const firstPage = await auditUseCase.execute(reader, appointmentId, { limit: 1 });
        expect(firstPage.events).toHaveLength(1);
        expect(firstPage.events.every((event) => event.action === "TRANSITION")).toBe(true);
        expect(firstPage.nextCursor).toBe(firstPage.events[0].id);
        const secondPage = await auditUseCase.execute(reader, appointmentId, { limit: 1, cursor: firstPage.nextCursor! });
        expect(secondPage.events).toHaveLength(1);
        expect(secondPage.events.every((event) => event.action === "TRANSITION")).toBe(true);
        expect(await tx.appointmentPaymentTransition.count({ where: { appointmentId, action: "READ", actorRef: `user:${reader}` } })).toBe(2);
        await expect(auditUseCase.execute(reader + 1, appointmentId, { limit: 10 })).rejects.toMatchObject({ statusCode: 403 });
      });
    } finally {
      if (previous === undefined) delete process.env.APPOINTMENT_PAYMENT_AUDIT_READ_USER_IDS;
      else process.env.APPOINTMENT_PAYMENT_AUDIT_READ_USER_IDS = previous;
    }
  });

  it("enforces owner/capability authorization over HTTP and persists the successful READ", async () => {
    const { appointmentId, ownerUserId } = await createCommittedFixture();
    const runner = new PrismaTransactionRunner(testPrisma);
    await new UpdateAppointmentPaymentUseCase(runner, paymentRepository).execute({ userId: ownerUserId, appointmentId,
      status: "FAILED",
      reasonCode: "PAYMENT_ATTEMPT_FAILED",
      commandId: crypto.randomUUID(),
    });
    const tokenService = new JwtAccessTokenService();
    const unauthorizedUserId = ownerUserId + 2_000_000_000;
    const capabilityUserId = ownerUserId + 1_000_000_000;
    const previous = process.env.APPOINTMENT_PAYMENT_AUDIT_READ_USER_IDS;
    try {
      delete process.env.APPOINTMENT_PAYMENT_AUDIT_READ_USER_IDS;
      AppointmentsController.injectDependencies({
        updateAppointmentPaymentUseCase: new UpdateAppointmentPaymentUseCase(runner, paymentRepository),
        readAppointmentPaymentAuditUseCase: new ReadAppointmentPaymentAuditUseCase(runner, paymentRepository, []),
      });
      const denied = await request(httpApp)
        .get(`/api/appointments/${appointmentId}/payment-audit`)
        .set("Authorization", `Bearer ${tokenService.sign({ id: unauthorizedUserId, role: "ADMIN" })}`);
      expect(denied.status).toBe(403);
      expect(await testPrisma.appointmentPaymentTransition.count({ where: { appointmentId, action: "READ" } })).toBe(0);

      process.env.APPOINTMENT_PAYMENT_AUDIT_READ_USER_IDS = String(capabilityUserId);
      AppointmentsController.injectDependencies({
        updateAppointmentPaymentUseCase: new UpdateAppointmentPaymentUseCase(runner, paymentRepository),
        readAppointmentPaymentAuditUseCase: new ReadAppointmentPaymentAuditUseCase(runner, paymentRepository, [capabilityUserId]),
      });
      const allowed = await request(httpApp)
        .get(`/api/appointments/${appointmentId}/payment-audit?limit=10`)
        .set("Authorization", `Bearer ${tokenService.sign({ id: capabilityUserId, role: "ADMIN" })}`);
      expect(allowed.status).toBe(200);
      expect(allowed.body.events).toHaveLength(1);
      expect(allowed.body.events[0]).toMatchObject({ action: "TRANSITION", toStatus: "FAILED" });
      expect(JSON.stringify(allowed.body)).not.toContain('"action":"READ"');
      expect(await testPrisma.appointmentPaymentTransition.count({ where: { appointmentId, action: "READ", actorRef: `user:${capabilityUserId}` } })).toBe(1);
    } finally {
      if (previous === undefined) delete process.env.APPOINTMENT_PAYMENT_AUDIT_READ_USER_IDS;
      else process.env.APPOINTMENT_PAYMENT_AUDIT_READ_USER_IDS = previous;
    }
  });
});
