import { afterAll, beforeAll, describe, expect, it } from "vitest";
import crypto from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { PrismaCatalogReader } from "@/modules/catalog/infrastructure/prisma/prisma-catalog-reader";
import { createOrReuseDemoAppointment } from "@/seed/seed-demo-appointment";
import { assertIsolatedPostgresTestTarget } from "../support/postgres-test-database-guard";

const testDatabaseUrl = process.env.TEST_DATABASE_URL_PSG;
if (!testDatabaseUrl) throw new Error("Se requiere TEST_DATABASE_URL_PSG para la integración seed.");
const testPrisma = new PrismaClient({ datasources: { db: { url: testDatabaseUrl } } });
const catalogReader = new PrismaCatalogReader();

describe.skipIf(process.env.RUN_POSTGRES_INTEGRATION !== "1")(
  "Demo appointment seed — PostgreSQL snapshots and identity",
  () => {
    const runId = crypto.randomUUID();
    const userIds: number[] = [];
    const appointmentIds: number[] = [];
    let tenantId: number;
    let specialtyId: number;
    let professionalProfileId: number;
    let clientProfileId: number;
    let affiliationId: number;
    let serviceId: number;
    let professional: { id: number; name: string; lastName: string | null; timeZone: string };
    let service: { id: number; durationMin: number; affiliationTenantId: number | null };

    beforeAll(async () => {
      const target = assertIsolatedPostgresTestTarget({
        url: testDatabaseUrl!,
        expectedHost: process.env.TEST_DATABASE_HOST,
        applicationHost: process.env.APP_DATABASE_HOST_FOR_TEST_GUARD,
      });
      const [database] = await testPrisma.$queryRaw<Array<{ name: string }>>`SELECT current_database() AS name`;
      if (database?.name !== target.databaseName) throw new Error("Prisma seed no está conectado a TEST_DATABASE_URL_PSG.");

      const tenant = await testPrisma.tenant.create({ data: { name: `Seed test ${runId}`, slug: `seed-test-${runId}` } });
      tenantId = tenant.id;
      const professionalUser = await testPrisma.user.create({
        data: { email: `seed-prof-${runId}@test.invalid`, password: "test", role: "PROFESSIONAL" },
      });
      userIds.push(professionalUser.id);
      const profile = await testPrisma.professionalProfile.create({
        data: { userId: professionalUser.id, name: "Profesional Seed", lastName: "Histórico", description: "Fixture", timeZone: "UTC" },
      });
      professionalProfileId = profile.id;
      professional = { id: profile.id, name: profile.name, lastName: profile.lastName, timeZone: "UTC" };
      const clientUser = await testPrisma.user.create({
        data: { email: `seed-client-${runId}@test.invalid`, password: "test", role: "CLIENT" },
      });
      userIds.push(clientUser.id);
      const client = await testPrisma.clientProfile.create({ data: { userId: clientUser.id, name: "Cliente Seed" } });
      clientProfileId = client.id;
      const affiliation = await testPrisma.professionalTenantAffiliation.create({
        data: { professionalProfileId, tenantId, status: "ACTIVE" },
      });
      affiliationId = affiliation.id;
      const specialty = await testPrisma.specialty.create({ data: { name: `Seed specialty ${runId}` } });
      specialtyId = specialty.id;
      const serviceRow = await testPrisma.service.create({
        data: {
          name: `Seed service ${runId}`,
          description: "Original description",
          durationMin: 30,
          price: "250.50",
          profileId: professionalProfileId,
          affiliationId,
          specialtyId,
        },
      });
      serviceId = serviceRow.id;
      service = { id: serviceRow.id, durationMin: 30, affiliationTenantId: tenantId };
    });

    afterAll(async () => {
      if (appointmentIds.length) await testPrisma.appointment.deleteMany({ where: { id: { in: appointmentIds } } });
      if (serviceId!) await testPrisma.service.deleteMany({ where: { id: serviceId } });
      if (affiliationId!) await testPrisma.professionalTenantAffiliation.deleteMany({ where: { id: affiliationId } });
      if (clientProfileId!) await testPrisma.clientProfile.deleteMany({ where: { id: clientProfileId } });
      if (professionalProfileId!) await testPrisma.professionalProfile.deleteMany({ where: { id: professionalProfileId } });
      if (specialtyId!) await testPrisma.specialty.deleteMany({ where: { id: specialtyId } });
      if (userIds.length) await testPrisma.user.deleteMany({ where: { id: { in: userIds } } });
      if (tenantId!) await testPrisma.tenant.deleteMany({ where: { id: tenantId } });
      await testPrisma.$disconnect();
    });

    it("creates a demo snapshot once and preserves it on reuse; another date creates another fixture", async () => {
      const dayOne = new Date("2030-01-10T00:00:00.000Z");
      const dayTwo = new Date("2030-01-11T00:00:00.000Z");
      const first = await testPrisma.$transaction((tx) => createOrReuseDemoAppointment(tx, catalogReader, {
        clientProfileId, professional, service, date: dayOne, startMin: 600,
        status: "PENDING", payment: "PENDING",
      }));
      appointmentIds.push(first.id);
      expect(first).toMatchObject({ creationSource: "DEMO_SEED", snapshotStatus: "VERIFIED", serviceNameSnapshot: `Seed service ${runId}` });
      expect(first.affiliationIdSnapshot).toBe(affiliationId);

      await testPrisma.service.update({ where: { id: serviceId }, data: { name: `Updated seed service ${runId}`, description: "Updated description" } });
      const reused = await testPrisma.$transaction((tx) => createOrReuseDemoAppointment(tx, catalogReader, {
        clientProfileId, professional, service, date: dayOne, startMin: 600,
        status: "PENDING", payment: "PENDING",
      }));
      expect(reused.id).toBe(first.id);
      expect(reused).toMatchObject({ creationSource: "DEMO_SEED", snapshotStatus: "VERIFIED", serviceNameSnapshot: `Seed service ${runId}`, serviceDescriptionSnapshot: "Original description" });

      const nextDay = await testPrisma.$transaction((tx) => createOrReuseDemoAppointment(tx, catalogReader, {
        clientProfileId, professional, service, date: dayTwo, startMin: 600,
        status: "PENDING", payment: "PENDING",
      }));
      appointmentIds.push(nextDay.id);
      expect(nextDay.id).not.toBe(first.id);
      expect(nextDay.serviceNameSnapshot).toBe(`Updated seed service ${runId}`);
    });

    it("does not promote a pre-existing legacy row when repairing temporal fields", async () => {
      const date = new Date("2030-01-12T00:00:00.000Z");
      const legacy = await testPrisma.appointment.create({
        data: {
          clientProfileId, professionalProfileId, serviceId, date, startMin: 600, endMin: 630,
          timeZone: null, startsAt: null, endsAt: null,
        },
      });
      appointmentIds.push(legacy.id);
      const reused = await testPrisma.$transaction((tx) => createOrReuseDemoAppointment(tx, catalogReader, {
        clientProfileId, professional, service, date, startMin: 600,
        status: "PENDING", payment: "PENDING",
      }));
      expect(reused.id).toBe(legacy.id);
      expect(reused).toMatchObject({
        creationSource: "LEGACY_UNKNOWN",
        snapshotStatus: "LEGACY_UNVERIFIED",
        serviceNameSnapshot: null,
        servicePriceSnapshot: null,
      });
    });

    it("skips only a demo fixture when the legacy service has no tenant affiliation", async () => {
      const result = await testPrisma.$transaction((tx) => createOrReuseDemoAppointment(tx, catalogReader, {
        clientProfileId,
        professional,
        service: { ...service, affiliationTenantId: null },
        date: new Date("2030-01-14T00:00:00.000Z"),
        startMin: 600,
        status: "PENDING",
        payment: "PENDING",
        skipIfUnbookable: true,
      }));
      expect(result).toBeNull();
    });

    it("rejects VERIFIED rows without the required snapshot fields at the database boundary", async () => {
      await expect(testPrisma.appointment.create({
        data: {
          clientProfileId,
          professionalProfileId,
          serviceId,
          date: new Date("2030-01-13T00:00:00.000Z"),
          startMin: 600,
          endMin: 630,
          timeZone: "UTC",
          startsAt: new Date("2030-01-13T10:00:00.000Z"),
          endsAt: new Date("2030-01-13T10:30:00.000Z"),
          snapshotStatus: "VERIFIED",
        },
      })).rejects.toThrow();
    });
  },
);
