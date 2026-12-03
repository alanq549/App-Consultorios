ALTER TABLE "Review"
  ADD COLUMN "professionalProfileId" INTEGER,
  ADD COLUMN "tenantIdSnapshot" INTEGER,
  ADD COLUMN "clientUserId" INTEGER;

-- Backfill only evidence carried by the appointment itself. Do not infer historical tenant
-- ownership from current professional affiliations.
UPDATE "Review" AS r
SET "professionalProfileId" = a."professionalProfileId",
    "tenantIdSnapshot" = a."tenantIdSnapshot",
    "clientUserId" = cp."userId"
FROM "Appointment" AS a
LEFT JOIN "ClientProfile" AS cp ON cp."id" = a."clientProfileId"
WHERE a."id" = r."appointmentId";

ALTER TABLE "Review" DROP CONSTRAINT "Review_appointmentId_fkey";
ALTER TABLE "Review" ADD CONSTRAINT "Review_appointmentId_fkey"
  FOREIGN KEY ("appointmentId") REFERENCES "Appointment"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "Review_professionalProfileId_tenantIdSnapshot_createdAt_idx"
  ON "Review"("professionalProfileId", "tenantIdSnapshot", "createdAt");
