BEGIN;

-- Lock Review first so pre-migration writers that already inserted can finish their later
-- ProfessionalProfile update instead of deadlocking against the reseed. Then drain/block rating
-- projection consumers. Ordinary profile reads remain available.
LOCK TABLE "Review" IN SHARE MODE;
LOCK TABLE "ProfessionalProfile" IN EXCLUSIVE MODE;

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
