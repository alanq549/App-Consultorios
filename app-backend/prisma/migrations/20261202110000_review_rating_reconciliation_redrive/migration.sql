BEGIN;

-- Fence in the same order as the legacy write path: drain Review writers before locking Profile.
-- This first reconciliation must be safe by itself; later migrations are not a substitute.
LOCK TABLE "Review" IN SHARE MODE;
LOCK TABLE "ProfessionalProfile" IN EXCLUSIVE MODE;

ALTER TABLE "ReviewOutboxEvent"
  ADD COLUMN "redriveCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "nextAttemptAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "deadLetterAt" TIMESTAMPTZ(3);

DROP INDEX "ReviewOutboxEvent_status_createdAt_id_idx";
CREATE INDEX "ReviewOutboxEvent_status_nextAttemptAt_createdAt_id_idx"
  ON "ReviewOutboxEvent"("status", "nextAttemptAt", "createdAt", "id");

CREATE TABLE "ReviewOutboxRedriveAudit" (
  "id" SERIAL NOT NULL,
  "eventId" UUID NOT NULL,
  "action" TEXT NOT NULL DEFAULT 'REDRIVE',
  "generation" INTEGER NOT NULL,
  "actorRef" TEXT NOT NULL,
  "reasonCode" TEXT NOT NULL,
  "reasonText" TEXT,
  "occurredAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ReviewOutboxRedriveAudit_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ReviewOutboxRedriveAudit_generation_check" CHECK ("generation" > 0)
);
CREATE UNIQUE INDEX "ReviewOutboxRedriveAudit_eventId_generation_key"
  ON "ReviewOutboxRedriveAudit"("eventId", "generation");
CREATE INDEX "ReviewOutboxRedriveAudit_eventId_occurredAt_idx"
  ON "ReviewOutboxRedriveAudit"("eventId", "occurredAt");

-- Tenant-ambiguous legacy rows remain visible only to their owner. They must not contribute to
-- the public professional reputation aggregate.
UPDATE "ProfessionalReviewRatingProjection" AS p
SET "effectiveRating" = CASE
  WHEN r."tenantIdSnapshot" IS NOT NULL AND r."rating" BETWEEN 1 AND 5 THEN r."rating"
  ELSE NULL
END
FROM "Review" AS r
WHERE r."id" = p."reviewId";

-- Rebuild the denormalized aggregate from the canonical per-review projection before enabling
-- the asynchronous consumer. This repairs any drift from the legacy read/compute/write path.
WITH projection_totals AS (
  SELECT
    "professionalProfileId",
    COUNT("effectiveRating")::INTEGER AS "ratingCount",
    COALESCE(AVG("effectiveRating"), 0)::DOUBLE PRECISION AS "ratingAvg"
  FROM "ProfessionalReviewRatingProjection"
  GROUP BY "professionalProfileId"
), totals_by_profile AS (
  SELECT
    pp."id",
    COALESCE(pt."ratingCount", 0) AS "ratingCount",
    COALESCE(pt."ratingAvg", 0) AS "ratingAvg"
  FROM "ProfessionalProfile" AS pp
  LEFT JOIN projection_totals AS pt ON pt."professionalProfileId" = pp."id"
)
UPDATE "ProfessionalProfile" AS pp
SET "ratingCount" = totals_by_profile."ratingCount",
    "ratingAvg" = totals_by_profile."ratingAvg"
FROM totals_by_profile
WHERE pp."id" = totals_by_profile."id";

COMMIT;
