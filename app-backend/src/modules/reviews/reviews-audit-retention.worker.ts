import {PrismaClient} from "@prisma/client";
import {PrismaReviewModerationAuditRetention} from "./infrastructure/prisma/prisma-review-moderation-audit-retention";
import { safeOperationalErrorCode } from "@/shared/observability/safe-operational-error-code";

if (process.env.REVIEW_AUDIT_PURGE_ENABLED !== "true") {
  console.info("[Reviews audit retention] worker disabled; set REVIEW_AUDIT_PURGE_ENABLED=true only after its isolated ACL gate passes");
} else {
  const purgeDatabaseUrl = process.env.REVIEW_AUDIT_PURGE_DATABASE_URL;
  if (!purgeDatabaseUrl) throw new Error("REVIEW_AUDIT_PURGE_DATABASE_URL must use the dedicated reviews_audit_worker login.");
  const purgePrisma = new PrismaClient({datasources: {db: {url: purgeDatabaseUrl}}});
  const retention = new PrismaReviewModerationAuditRetention(purgePrisma);
  const INTERVAL_MS = 60 * 60 * 1000;
  let running = false;

  async function runOnce() {
    if (running) return;
    running = true;
    try {
      const count = await retention.purgeExpiredCommentEvidence();
      if (count) console.info(`[Reviews audit retention] purged ${count} expired comment digests`);
    } catch (error) {
      console.error("[Reviews audit retention] purge failed", {
        code: safeOperationalErrorCode(error, "UNKNOWN_REVIEW_AUDIT_PURGE_ERROR"),
      });
    } finally { running = false; }
  }

  void runOnce();
  const timer = setInterval(() => void runOnce(), INTERVAL_MS);
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => { clearInterval(timer); void purgePrisma.$disconnect().finally(() => process.exit(0)); });
  }
}
