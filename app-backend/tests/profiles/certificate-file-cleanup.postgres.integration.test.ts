import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CertificateFileCleanupWorker } from "@/modules/profiles/infrastructure/certificate-file-cleanup.worker";
import { PrismaCertificateFileCleanupRepository } from "@/modules/profiles/infrastructure/prisma/prisma-certificate-file-cleanup-repository";
import { LocalCertificateFileStorageAdapter } from "@/modules/profiles/infrastructure/storage/local-certificate-file-storage.adapter";
import { assertIsolatedPostgresTestTarget } from "../support/postgres-test-database-guard";

const enabled = process.env.RUN_CERTIFICATE_CLEANUP_POSTGRES_TEST === "true";
const databaseUrl = enabled ? process.env.TEST_DATABASE_URL_PSG : undefined;
if (enabled && !databaseUrl) {
  throw new Error("RUN_CERTIFICATE_CLEANUP_POSTGRES_TEST requiere TEST_DATABASE_URL_PSG explícita.");
}
const testPrisma = new PrismaClient({
  datasources: { db: { url: databaseUrl ?? "postgresql://disabled:disabled@localhost:5432/disabled_test" } },
});
const describePostgres = enabled ? describe : describe.skip;
const eventIds: number[] = [];
const originalStorageRoot = process.env.FILE_STORAGE_ROOT;
let storageRoot: string;
let fileName: string;

describePostgres("certificate file cleanup (PostgreSQL + local storage)", () => {
  beforeAll(async () => {
    assertIsolatedPostgresTestTarget({
      url: databaseUrl!,
      expectedHost: process.env.TEST_DATABASE_HOST,
      applicationHost: process.env.APP_DATABASE_HOST_FOR_TEST_GUARD,
      applicationDatabaseName: process.env.APP_DATABASE_NAME_FOR_TEST_GUARD,
    });
    const target = await testPrisma.$queryRaw<Array<{ database: string }>>`SELECT current_database() AS database`;
    if (target[0]?.database !== new URL(databaseUrl!).pathname.slice(1)) {
      throw new Error("Prisma no está conectado a TEST_DATABASE_URL_PSG.");
    }
    storageRoot = await fs.mkdtemp(path.join(os.tmpdir(), "certificate-cleanup-test-"));
    process.env.FILE_STORAGE_ROOT = storageRoot;
    fileName = `integration-${Date.now()}.pdf`;
    await fs.mkdir(path.join(storageRoot, "certificates"), { recursive: true });
    await fs.writeFile(path.join(storageRoot, "certificates", fileName), "%PDF synthetic fixture");
  });

  afterAll(async () => {
    if (eventIds.length) {
      await testPrisma.certificateFileCleanupEvent.deleteMany({ where: { id: { in: eventIds } } });
    }
    await testPrisma.$disconnect();
    if (storageRoot) await fs.rm(storageRoot, { recursive: true, force: true });
    if (originalStorageRoot === undefined) delete process.env.FILE_STORAGE_ROOT;
    else process.env.FILE_STORAGE_ROOT = originalStorageRoot;
  });

  it("claims the durable event, deletes from configured storage, and records completion", async () => {
    const event = await testPrisma.certificateFileCleanupEvent.create({
      data: {
        certificateId: 987_654_321,
        fileReference: `/certificates/${fileName}`,
        requestedByUserId: 987_654_321,
      },
      select: { id: true },
    });
    eventIds.push(event.id);

    // A fresh adapter observes the same mounted root after a worker/process restart.
    const afterRestart = new LocalCertificateFileStorageAdapter();
    await expect(afterRestart.resolveDownload(`/certificates/${fileName}`)).resolves.not.toBeNull();

    const worker = new CertificateFileCleanupWorker(
      new PrismaCertificateFileCleanupRepository(testPrisma),
      afterRestart,
    );
    await expect(worker.processBatch()).resolves.toEqual({ completed: 1, retried: 0, dead: 0 });
    await expect(afterRestart.resolveDownload(`/certificates/${fileName}`)).resolves.toBeNull();
    await expect(testPrisma.certificateFileCleanupEvent.findUniqueOrThrow({ where: { id: event.id } })).resolves.toMatchObject({
      status: "DONE",
      attemptCount: 1,
      completedAt: expect.any(Date),
    });
  });

  it("reclaims expired leases and fences the previous claimant", async () => {
    const event = await testPrisma.certificateFileCleanupEvent.create({
      data: {
        certificateId: 987_654_322,
        fileReference: "/certificates/missing-idempotent.pdf",
        requestedByUserId: 987_654_321,
      },
      select: { id: true },
    });
    eventIds.push(event.id);
    const repository = new PrismaCertificateFileCleanupRepository(testPrisma);
    const [oldClaim] = await repository.claimBatch(1, 60_000);
    expect(oldClaim.id).toBe(event.id);

    await testPrisma.certificateFileCleanupEvent.update({
      where: { id: event.id },
      data: { leaseUntil: new Date(Date.now() - 1_000) },
    });
    const [currentClaim] = await repository.claimBatch(1, 60_000);
    expect(currentClaim).toMatchObject({ id: event.id, attemptCount: 2 });
    expect(currentClaim.leaseToken).not.toBe(oldClaim.leaseToken);
    await expect(repository.fail(event.id, oldClaim.leaseToken, oldClaim.attemptCount, "UNKNOWN_CERTIFICATE_CLEANUP_ERROR"))
      .resolves.toBe("FENCED");
    await expect(repository.complete(event.id, oldClaim.leaseToken)).resolves.toBe(false);
    await expect(repository.complete(event.id, currentClaim.leaseToken)).resolves.toBe(true);
  });
});
