import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assertIsolatedPostgresTestTarget } from "../support/postgres-test-database-guard";

// Prevent Vitest's dotenv loading from connecting to a remote DB during the default unit suite.
const databaseUrl = process.env.RUN_CERTIFICATE_CASCADE_POSTGRES_TEST === "true"
  ? process.env.TEST_DATABASE_URL_PSG
  : undefined;
if (process.env.RUN_CERTIFICATE_CASCADE_POSTGRES_TEST === "true" && !databaseUrl) {
  throw new Error("RUN_CERTIFICATE_CASCADE_POSTGRES_TEST requiere TEST_DATABASE_URL_PSG explícita.");
}
const testPrisma = new PrismaClient({
  datasources: { db: { url: databaseUrl ?? "postgresql://disabled:disabled@localhost:5432/disabled_test" } },
});
const describePostgres = databaseUrl ? describe : describe.skip;
const createdUserIds: number[] = [];
const createdProfileIds: number[] = [];
const createdCertificateIds: number[] = [];

describePostgres("certificate cascade restrictions (PostgreSQL)", () => {
  beforeAll(async () => {
    assertIsolatedPostgresTestTarget({
      url: databaseUrl!,
      expectedHost: process.env.TEST_DATABASE_HOST,
      applicationHost: process.env.APP_DATABASE_HOST_FOR_TEST_GUARD,
      applicationDatabaseName: process.env.APP_DATABASE_NAME_FOR_TEST_GUARD,
    });
    const target = await testPrisma.$queryRaw<Array<{ database: string }>>`SELECT current_database() AS database`;
    const expectedDatabase = new URL(databaseUrl!).pathname.slice(1);
    if (target[0]?.database !== expectedDatabase) {
      throw new Error("Prisma no está conectado a TEST_DATABASE_URL_PSG.");
    }
  });

  afterAll(async () => {
    if (createdCertificateIds.length) {
      await testPrisma.certificate.deleteMany({ where: { id: { in: createdCertificateIds } } });
    }
    if (createdProfileIds.length) {
      await testPrisma.professionalProfile.deleteMany({ where: { id: { in: createdProfileIds } } });
    }
    if (createdUserIds.length) {
      await testPrisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    await testPrisma.$disconnect();
  });

  it("blocks deleting a profile or user while certificate rows still own files", async () => {
    const user = await testPrisma.user.create({
      data: {
        email: `certificate-cascade-${Date.now()}@test.invalid`,
        password: "integration-test",
        role: "PROFESSIONAL",
      },
      select: { id: true },
    });
    createdUserIds.push(user.id);

    const profile = await testPrisma.professionalProfile.create({
      data: { userId: user.id, name: "Cascade test", description: "Synthetic fixture" },
      select: { id: true },
    });
    createdProfileIds.push(profile.id);

    const certificate = await testPrisma.certificate.create({
      data: {
        name: "Synthetic certificate",
        issuedBy: "Test fixture",
        issuedDate: new Date("2025-01-01T00:00:00.000Z"),
        fileUrl: "/certificates/synthetic-cascade-test.pdf",
        profileId: profile.id,
      },
      select: { id: true },
    });
    createdCertificateIds.push(certificate.id);

    await expect(testPrisma.professionalProfile.delete({ where: { id: profile.id } })).rejects.toThrow(/violates RESTRICT setting/);
    await expect(testPrisma.user.delete({ where: { id: user.id } })).rejects.toThrow(/violates RESTRICT setting/);

    await expect(testPrisma.certificate.count({ where: { id: certificate.id } })).resolves.toBe(1);
    await expect(testPrisma.professionalProfile.count({ where: { id: profile.id } })).resolves.toBe(1);
  });
});
