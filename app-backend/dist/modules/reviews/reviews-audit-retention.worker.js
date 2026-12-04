"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const client_1 = require("@prisma/client");
const prisma_review_moderation_audit_retention_1 = require("./infrastructure/prisma/prisma-review-moderation-audit-retention");
const safe_operational_error_code_1 = require("@/shared/observability/safe-operational-error-code");
if (process.env.REVIEW_AUDIT_PURGE_ENABLED !== "true") {
    console.info("[Reviews audit retention] worker disabled; set REVIEW_AUDIT_PURGE_ENABLED=true only after its isolated ACL gate passes");
}
else {
    const purgeDatabaseUrl = process.env.REVIEW_AUDIT_PURGE_DATABASE_URL;
    if (!purgeDatabaseUrl)
        throw new Error("REVIEW_AUDIT_PURGE_DATABASE_URL must use the dedicated reviews_audit_worker login.");
    const purgePrisma = new client_1.PrismaClient({ datasources: { db: { url: purgeDatabaseUrl } } });
    const retention = new prisma_review_moderation_audit_retention_1.PrismaReviewModerationAuditRetention(purgePrisma);
    const INTERVAL_MS = 60 * 60 * 1000;
    let running = false;
    async function runOnce() {
        if (running)
            return;
        running = true;
        try {
            const count = await retention.purgeExpiredCommentEvidence();
            if (count)
                console.info(`[Reviews audit retention] purged ${count} expired comment digests`);
        }
        catch (error) {
            console.error("[Reviews audit retention] purge failed", {
                code: (0, safe_operational_error_code_1.safeOperationalErrorCode)(error, "UNKNOWN_REVIEW_AUDIT_PURGE_ERROR"),
            });
        }
        finally {
            running = false;
        }
    }
    void runOnce();
    const timer = setInterval(() => void runOnce(), INTERVAL_MS);
    for (const signal of ["SIGINT", "SIGTERM"]) {
        process.once(signal, () => { clearInterval(timer); void purgePrisma.$disconnect().finally(() => process.exit(0)); });
    }
}
