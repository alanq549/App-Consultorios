BEGIN;

-- Keep the same lock order in every data-reconciliation migration: Review writers drain before
-- the profile projection lock is requested.
LOCK TABLE "Review" IN SHARE MODE;
LOCK TABLE "ProfessionalProfile" IN EXCLUSIVE MODE;

-- Reconcile Profile from canonical Reviews first. Tenant-ambiguous legacy reviews stay out of
-- the public rating population, matching D9-3.
WITH review_totals AS (
  SELECT
    "professionalProfileId",
    COUNT(*)::INTEGER AS "ratingCount",
    AVG("rating")::DOUBLE PRECISION AS "ratingAvg"
  FROM "Review"
  WHERE "professionalProfileId" IS NOT NULL
    AND "tenantIdSnapshot" IS NOT NULL
    AND "rating" BETWEEN 1 AND 5
  GROUP BY "professionalProfileId"
), totals_by_profile AS (
  SELECT
    pp."id",
    COALESCE(rt."ratingCount", 0) AS "ratingCount",
    COALESCE(rt."ratingAvg", 0) AS "ratingAvg"
  FROM "ProfessionalProfile" AS pp
  LEFT JOIN review_totals AS rt ON rt."professionalProfileId" = pp."id"
)
UPDATE "ProfessionalProfile" AS pp
SET "ratingCount" = totals_by_profile."ratingCount",
    "ratingAvg" = totals_by_profile."ratingAvg"
FROM totals_by_profile
WHERE pp."id" = totals_by_profile."id";

-- Re-seed per-review cursors from the same source after the aggregate is reconciled.
DELETE FROM "ProfessionalReviewRatingProjection";
INSERT INTO "ProfessionalReviewRatingProjection"
  ("reviewId", "professionalProfileId", "lastAppliedVersion", "effectiveRating", "updatedAt")
SELECT
  "id",
  "professionalProfileId",
  "aggregateVersion",
  CASE WHEN "tenantIdSnapshot" IS NOT NULL AND "rating" BETWEEN 1 AND 5 THEN "rating" ELSE NULL END,
  CURRENT_TIMESTAMP
FROM "Review"
WHERE "professionalProfileId" IS NOT NULL;

COMMIT;
