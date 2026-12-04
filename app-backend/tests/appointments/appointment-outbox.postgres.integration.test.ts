import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { PrismaTransactionRunner } from "@/shared/database/prisma-transaction-context";
import { PrismaAppointmentOutbox } from "@/modules/appointments/infrastructure/prisma/prisma-appointment-outbox";
import { assertIsolatedPostgresTestTarget } from "../support/postgres-test-database-guard";

const databaseUrl = process.env.TEST_DATABASE_URL_PSG;
if (!databaseUrl) throw new Error("Se requiere TEST_DATABASE_URL_PSG para Appointment Outbox integration.");

const testPrisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
const createdAppointmentIds: number[] = [];
const createdServiceIds: number[] = [];
const createdSpecialtyIds: number[] = [];
const createdProfessionalProfileIds: number[] = [];
const createdUserIds: number[] = [];

describe.skipIf(process.env.RUN_POSTGRES_INTEGRATION !== "1")(
  "Appointment outbox PostgreSQL integration",
  () => {
    beforeAll(async () => {
      const target = assertIsolatedPostgresTestTarget({
        url: databaseUrl!,
        expectedHost: process.env.TEST_DATABASE_HOST,
        applicationHost: process.env.APP_DATABASE_HOST_FOR_TEST_GUARD,
      });
      const rows = await testPrisma.$queryRaw<Array<{ database: string }>>`SELECT current_database() AS database`;
      if (rows[0]?.database !== target.databaseName) {
        throw new Error("Prisma no está conectado a TEST_DATABASE_URL_PSG.");
      }
    });

    afterAll(async () => {
      for (const appointmentId of createdAppointmentIds) {
        await testPrisma.appointmentOutboxEvent.deleteMany({
          where: { payload: { path: ["appointmentId"], equals: appointmentId } },
        });
      }
      await testPrisma.appointment.deleteMany({ where: { id: { in: createdAppointmentIds } } });
      await testPrisma.service.deleteMany({ where: { id: { in: createdServiceIds } } });
      await testPrisma.specialty.deleteMany({ where: { id: { in: createdSpecialtyIds } } });
      await testPrisma.professionalProfile.deleteMany({ where: { id: { in: createdProfessionalProfileIds } } });
      await testPrisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
      await testPrisma.$disconnect();
    });

    it("persists the event with its transaction and rolls it back when the booking transaction fails", async () => {
      const repo = new PrismaAppointmentOutbox();
      const runner = new PrismaTransactionRunner(testPrisma);
      const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const clientUser = await testPrisma.user.create({
        data: { email: `appointment-outbox-client-${suffix}@test.invalid`, password: "integration-test", role: "CLIENT" },
        select: { id: true },
      });
      createdUserIds.push(clientUser.id);
      const clientProfile = await testPrisma.clientProfile.create({
        data: { userId: clientUser.id, name: "Synthetic outbox client" },
        select: { id: true, userId: true },
      });
      const professionalUser = await testPrisma.user.create({
        data: { email: `appointment-outbox-professional-${suffix}@test.invalid`, password: "integration-test", role: "PROFESSIONAL" },
        select: { id: true },
      });
      createdUserIds.push(professionalUser.id);
      const professionalProfile = await testPrisma.professionalProfile.create({
        data: { userId: professionalUser.id, name: "Synthetic outbox professional", description: "Integration fixture" },
        select: { id: true },
      });
      createdProfessionalProfileIds.push(professionalProfile.id);
      const specialty = await testPrisma.specialty.create({ data: { name: `Outbox test ${suffix}` }, select: { id: true } });
      createdSpecialtyIds.push(specialty.id);
      const service = await testPrisma.service.create({
        data: {
          name: `Outbox service ${suffix}`,
          description: "Integration fixture",
          durationMin: 30,
          price: 100,
          profileId: professionalProfile.id,
          specialtyId: specialty.id,
        },
        select: { id: true },
      });
      createdServiceIds.push(service.id);
      const appointmentId = (await testPrisma.appointment.create({
        data: {
          clientProfileId: clientProfile.id,
          professionalProfileId: professionalProfile.id,
          serviceId: service.id,
          date: new Date("2035-01-02T00:00:00.000Z"),
          startMin: 120,
          endMin: 150,
          timeZone: "UTC",
          startsAt: new Date("2035-01-02T02:00:00.000Z"),
          endsAt: new Date("2035-01-02T02:30:00.000Z"),
          tenantIdSnapshot: null,
        },
        select: { id: true },
      })).id;
      createdAppointmentIds.push(appointmentId);

      await runner.run((tx) => repo.enqueue({
        aggregateId: appointmentId,
        aggregateVersion: 1,
        eventOrdinal: 0,
        eventType: "APPOINTMENT_CREATED",
        payload: { appointmentId, clientUserId: clientProfile.userId, professionalUserId: professionalUser.id },
      }, tx));

      const committed = await testPrisma.appointmentOutboxEvent.findFirst({
        where: { aggregateId: appointmentId },
      });
      expect(committed).toMatchObject({
        eventType: "APPOINTMENT_CREATED",
        payload: { appointmentId, clientUserId: clientProfile.userId, professionalUserId: professionalUser.id },
        processedAt: null,
      });

      const rolledBackId = (await testPrisma.appointment.create({
        data: {
          clientProfileId: clientProfile.id,
          professionalProfileId: professionalProfile.id,
          serviceId: service.id,
          date: new Date("2035-01-02T00:00:00.000Z"),
          startMin: 180,
          endMin: 210,
          timeZone: "UTC",
          startsAt: new Date("2035-01-02T03:00:00.000Z"),
          endsAt: new Date("2035-01-02T03:30:00.000Z"),
          tenantIdSnapshot: null,
        },
        select: { id: true },
      })).id;
      createdAppointmentIds.push(rolledBackId);
      await expect(runner.run(async (tx) => {
        await repo.enqueue({
          aggregateId: rolledBackId,
          aggregateVersion: 1,
          eventOrdinal: 0,
          eventType: "APPOINTMENT_CREATED",
          payload: { appointmentId: rolledBackId, clientUserId: null, professionalUserId: professionalUser.id },
        }, tx);
        throw new Error("force rollback");
      })).rejects.toThrow("force rollback");

      const rolledBack = await testPrisma.appointmentOutboxEvent.findFirst({
        where: { aggregateId: rolledBackId },
      });
      expect(rolledBack).toBeNull();
    });
  },
);
