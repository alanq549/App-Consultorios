CREATE TYPE "ReviewOutboxStatus" AS ENUM ('PENDING', 'PROCESSED', 'DEAD');

ALTER TABLE "Review"
  ADD COLUMN "aggregateVersion" INTEGER NOT NULL DEFAULT 1;

CREATE TABLE "ReviewOutboxEvent" (
  "id" SERIAL NOT NULL,
  "eventId" UUID NOT NULL DEFAULT gen_random_uuid(),
  "reviewId" INTEGER NOT NULL,
  "aggregateVersion" INTEGER NOT NULL,
  "eventType" TEXT NOT NULL,
  "professionalProfileId" INTEGER NOT NULL,
  "publicationState" TEXT NOT NULL,
  "effectiveRating" INTEGER,
  "status" "ReviewOutboxStatus" NOT NULL DEFAULT 'PENDING',
  "attemptCount" INTEGER NOT NULL DEFAULT 0,
  "lastErrorCode" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "processedAt" TIMESTAMPTZ(3),
  CONSTRAINT "ReviewOutboxEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ReviewOutboxEvent_rating_range_check"
    CHECK ("effectiveRating" IS NULL OR "effectiveRating" BETWEEN 1 AND 5),
  CONSTRAINT "ReviewOutboxEvent_version_check" CHECK ("aggregateVersion" > 0)
);

CREATE UNIQUE INDEX "ReviewOutboxEvent_eventId_key" ON "ReviewOutboxEvent"("eventId");
CREATE UNIQUE INDEX "ReviewOutboxEvent_reviewId_aggregateVersion_eventType_key"
  ON "ReviewOutboxEvent"("reviewId", "aggregateVersion", "eventType");
CREATE INDEX "ReviewOutboxEvent_status_createdAt_id_idx"
  ON "ReviewOutboxEvent"("status", "createdAt", "id");

CREATE TABLE "ProfessionalReviewRatingProjection" (
  "reviewId" INTEGER NOT NULL,
  "professionalProfileId" INTEGER NOT NULL,
  "lastAppliedVersion" INTEGER NOT NULL,
  "effectiveRating" INTEGER,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ProfessionalReviewRatingProjection_pkey" PRIMARY KEY ("reviewId"),
  CONSTRAINT "ProfessionalReviewRatingProjection_rating_range_check"
    CHECK ("effectiveRating" IS NULL OR "effectiveRating" BETWEEN 1 AND 5),
  CONSTRAINT "ProfessionalReviewRatingProjection_version_check" CHECK ("lastAppliedVersion" > 0)
);

CREATE INDEX "ProfessionalReviewRatingProjection_professionalProfileId_idx"
  ON "ProfessionalReviewRatingProjection"("professionalProfileId");

-- Existing profile aggregates already include these reviews. Seed the per-review cursor so
-- retries or a future rebuild do not count historical reviews a second time.
INSERT INTO "ProfessionalReviewRatingProjection"
  ("reviewId", "professionalProfileId", "lastAppliedVersion", "effectiveRating", "updatedAt")
SELECT "id", "professionalProfileId", "aggregateVersion", "rating", CURRENT_TIMESTAMP
FROM "Review"
WHERE "professionalProfileId" IS NOT NULL
ON CONFLICT ("reviewId") DO NOTHING;
