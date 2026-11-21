import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { PrismaTransactionRunner } from "@/shared/database/prisma-transaction-context";
import { PrismaAppointmentOutbox } from "@/modules/appointments/infrastructure/prisma/prisma-appointment-outbox";
import { assertIsolatedPostgresTestTarget } from "../support/postgres-test-database-guard";

const databaseUrl = process.env.TEST_DATABASE_URL_PSG;
if (!databaseUrl) throw new Error("Se requiere TEST_DATABASE_URL_PSG para Appointment Outbox integration.");

const testPrisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
const createdAppointmentIds: number[] = [];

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
      await testPrisma.$disconnect();
    });

    it("persists the event with its transaction and rolls it back when the booking transaction fails", async () => {
      const repo = new PrismaAppointmentOutbox();
      const runner = new PrismaTransactionRunner(testPrisma);
      const appointmentId = Math.floor(Math.random() * 1_000_000_000) + 1;
      createdAppointmentIds.push(appointmentId);

      await runner.run((tx) => repo.enqueue({
        aggregateId: appointmentId,
        aggregateVersion: 1,
        eventOrdinal: 0,
        eventType: "APPOINTMENT_CREATED",
        payload: { appointmentId, clientUserId: 21, professionalUserId: 34 },
      }, tx));

      const committed = await testPrisma.appointmentOutboxEvent.findFirst({
        where: { aggregateId: appointmentId },
      });
      expect(committed).toMatchObject({
        eventType: "APPOINTMENT_CREATED",
        payload: { appointmentId, clientUserId: 21, professionalUserId: 34 },
        processedAt: null,
      });

      const rolledBackId = appointmentId + 1;
      createdAppointmentIds.push(rolledBackId);
      await expect(runner.run(async (tx) => {
        await repo.enqueue({
          aggregateId: rolledBackId,
          aggregateVersion: 1,
          eventOrdinal: 0,
          eventType: "APPOINTMENT_CREATED",
          payload: { appointmentId: rolledBackId, clientUserId: null, professionalUserId: 34 },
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
