"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaCertificateFileCleanupRepository = void 0;
const node_crypto_1 = require("node:crypto");
const safe_operational_error_code_1 = require("@/shared/observability/safe-operational-error-code");
const MAX_ATTEMPTS = 8;
const BASE_RETRY_DELAY_MS = 5000;
const MAX_RETRY_DELAY_MS = 60 * 60 * 1000;
class PrismaCertificateFileCleanupRepository {
    constructor(client) {
        this.client = client;
    }
    async claimBatch(limit, leaseMs) {
        const now = new Date();
        const leaseToken = (0, node_crypto_1.randomUUID)();
        const leaseUntil = new Date(now.getTime() + leaseMs);
        return this.client.$queryRaw `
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
    async complete(id, leaseToken) {
        const result = await this.client.certificateFileCleanupEvent.updateMany({
            where: { id, status: "LEASED", leaseToken, leaseUntil: { gt: new Date() } },
            data: { status: "DONE", completedAt: new Date(), leaseToken: null, leaseUntil: null, lastErrorCode: null },
        });
        return result.count === 1;
    }
    async fail(id, leaseToken, attemptCount, errorCode) {
        const dead = attemptCount >= MAX_ATTEMPTS;
        const delay = Math.min(MAX_RETRY_DELAY_MS, BASE_RETRY_DELAY_MS * 2 ** Math.max(0, attemptCount - 1));
        const result = await this.client.certificateFileCleanupEvent.updateMany({
            where: { id, status: "LEASED", leaseToken, leaseUntil: { gt: new Date() } },
            data: {
                status: dead ? "DEAD" : "PENDING",
                nextAttemptAt: dead ? new Date() : new Date(Date.now() + delay),
                leaseToken: null,
                leaseUntil: null,
                lastErrorCode: (0, safe_operational_error_code_1.safeOperationalErrorCode)({ code: errorCode }, "UNKNOWN_CERTIFICATE_CLEANUP_ERROR"),
            },
        });
        if (result.count !== 1)
            return "FENCED";
        return dead ? "DEAD" : "RETRIED";
    }
}
exports.PrismaCertificateFileCleanupRepository = PrismaCertificateFileCleanupRepository;
