-- D10-3: persist the originating Review tenant on every durable projection event.
-- Backfill from the authoritative aggregate; nullable remains valid for legacy/personal reviews.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "ReviewOutboxEvent" event
    LEFT JOIN "Review" review ON review."id" = event."reviewId"
    WHERE review."id" IS NULL
  ) THEN
    RAISE EXCEPTION 'REVIEW_OUTBOX_ORPHANED_SOURCE';
  END IF;
END $$;

ALTER TABLE "ReviewOutboxEvent"
ADD COLUMN "tenantIdSnapshot" INTEGER;

UPDATE "ReviewOutboxEvent" event
SET "tenantIdSnapshot" = review."tenantIdSnapshot"
FROM "Review" review
WHERE review."id" = event."reviewId";

CREATE INDEX "ReviewOutboxEvent_tenantIdSnapshot_status_nextAttemptAt_idx"
ON "ReviewOutboxEvent"("tenantIdSnapshot", "status", "nextAttemptAt");
