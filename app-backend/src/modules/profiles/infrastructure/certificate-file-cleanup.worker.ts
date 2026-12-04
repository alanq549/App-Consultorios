import cron from "node-cron";
import prisma from "@/shared/database/prisma";
import { backgroundWorkersEnabled } from "@/shared/observability/background-workers-enabled";
import { safeOperationalErrorCode } from "@/shared/observability/safe-operational-error-code";
import { PrismaCertificateFileCleanupRepository } from "./prisma/prisma-certificate-file-cleanup-repository";
import { LocalCertificateFileStorageAdapter } from "./storage/local-certificate-file-storage.adapter";
import type { CertificateFileCleanupRepositoryPort } from "../application/ports/certificate-file-cleanup-repository.port";
import type { CertificateFileStoragePort } from "../application/ports/certificate-file-storage.port";

const repository = new PrismaCertificateFileCleanupRepository(prisma);
const storage = new LocalCertificateFileStorageAdapter();
let running = false;

export class CertificateFileCleanupWorker {
  constructor(
    private readonly repositoryPort: CertificateFileCleanupRepositoryPort,
    private readonly storagePort: CertificateFileStoragePort,
    private readonly alert: (fields: { cleanupId: number; code: string }) => void = (fields) =>
      console.error("[Profiles] certificate cleanup attempt failed", fields),
  ) {}

  async processBatch(limit = 20): Promise<{ completed: number; retried: number; dead: number }> {
    const claims = await this.repositoryPort.claimBatch(limit, 60_000);
    let completed = 0;
    let retried = 0;
    let dead = 0;
    for (const claim of claims) {
      try {
        await this.storagePort.deleteFile(claim.fileReference);
        if (await this.repositoryPort.complete(claim.id, claim.leaseToken)) completed++;
      } catch (error) {
        const code = safeOperationalErrorCode(error, "UNKNOWN_CERTIFICATE_CLEANUP_ERROR");
        const failure = await this.repositoryPort.fail(claim.id, claim.leaseToken, claim.attemptCount, code);
        if (failure === "RETRIED") retried++;
        if (failure === "DEAD") dead++;
        this.alert({
          cleanupId: claim.id,
          code,
        });
      }
    }
    return { completed, retried, dead };
  }
}

const worker = new CertificateFileCleanupWorker(repository, storage);
export async function processCertificateFileCleanupBatch(limit = 20) {
  return worker.processBatch(limit);
}

if (backgroundWorkersEnabled()) cron.schedule("*/10 * * * * *", async () => {
  if (running) return;
  running = true;
  try {
    const result = await worker.processBatch();
    if (result.completed || result.retried || result.dead) console.info("[Profiles] certificate cleanup batch", result);
  } catch (error) {
    console.error("[Profiles] certificate cleanup batch failed", {
      code: safeOperationalErrorCode(error, "UNKNOWN_CERTIFICATE_CLEANUP_ERROR"),
    });
  } finally {
    running = false;
  }
});
