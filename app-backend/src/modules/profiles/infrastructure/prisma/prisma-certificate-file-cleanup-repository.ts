import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import type { CertificateFileCleanupRepositoryPort } from "../../application/ports/certificate-file-cleanup-repository.port";
import { safeOperationalErrorCode } from "@/shared/observability/safe-operational-error-code";

const MAX_ATTEMPTS = 8;
const BASE_RETRY_DELAY_MS = 5_000;
const MAX_RETRY_DELAY_MS = 60 * 60 * 1000;

export class PrismaCertificateFileCleanupRepository implements CertificateFileCleanupRepositoryPort {
  constructor(private readonly client: PrismaClient) {}

  async claimBatch(limit: number, leaseMs: number) {
    const now = new Date();
    const leaseToken = randomUUID();
    const leaseUntil = new Date(now.getTime() + leaseMs);
    return this.client.$queryRaw<Array<{
      id: number;
      fileReference: string;
      attemptCount: number;
      leaseToken: string;
    }>>`
      WITH candidates AS (
        SELECT "id"
        FROM "CertificateFileCleanupEvent"
        WHERE ("status" = 'PENDING'::"CertificateFileCleanupStatus" AND "nextAttemptAt" <= ${now})
           OR ("status" = 'LEASED'::"CertificateFileCleanupStatus" AND "leaseUntil" <= ${now})
        ORDER BY "nextAttemptAt", "id"
        FOR UPDATE SKIP LOCKED
        LIMIT ${limit}
      )
      UPDATE "CertificateFileCleanupEvent" AS event
      SET "status" = 'LEASED'::"CertificateFileCleanupStatus",
          "leaseToken" = ${leaseToken},
          "leaseUntil" = ${leaseUntil},
          "attemptCount" = event."attemptCount" + 1,
          "lastErrorCode" = NULL
      FROM candidates
      WHERE event."id" = candidates."id"
      RETURNING event."id", event."fileReference", event."attemptCount", event."leaseToken"
    `;
  }

  async complete(id: number, leaseToken: string): Promise<boolean> {
    const result = await this.client.certificateFileCleanupEvent.updateMany({
      where: { id, status: "LEASED", leaseToken, leaseUntil: { gt: new Date() } },
      data: { status: "DONE", completedAt: new Date(), leaseToken: null, leaseUntil: null, lastErrorCode: null },
    });
    return result.count === 1;
  }

  async fail(id: number, leaseToken: string, attemptCount: number, errorCode: string): Promise<"RETRIED" | "DEAD" | "FENCED"> {
    const dead = attemptCount >= MAX_ATTEMPTS;
    const delay = Math.min(MAX_RETRY_DELAY_MS, BASE_RETRY_DELAY_MS * 2 ** Math.max(0, attemptCount - 1));
    const result = await this.client.certificateFileCleanupEvent.updateMany({
      where: { id, status: "LEASED", leaseToken, leaseUntil: { gt: new Date() } },
      data: {
        status: dead ? "DEAD" : "PENDING",
        nextAttemptAt: dead ? new Date() : new Date(Date.now() + delay),
        leaseToken: null,
        leaseUntil: null,
        lastErrorCode: safeOperationalErrorCode({ code: errorCode }, "UNKNOWN_CERTIFICATE_CLEANUP_ERROR"),
      },
    });
    if (result.count !== 1) return "FENCED";
    return dead ? "DEAD" : "RETRIED";
  }
}
