CREATE TYPE "AppointmentSnapshotStatus" AS ENUM ('VERIFIED', 'LEGACY_UNVERIFIED');
CREATE TYPE "AppointmentCreationSource" AS ENUM ('APPLICATION', 'DEMO_SEED', 'LEGACY_UNKNOWN');

ALTER TABLE "Appointment"
  ADD COLUMN "serviceNameSnapshot" TEXT,
  ADD COLUMN "serviceDescriptionSnapshot" TEXT,
  ADD COLUMN "servicePriceSnapshot" DECIMAL(10,2),
  ADD COLUMN "serviceCurrencySnapshot" TEXT,
  ADD COLUMN "serviceDurationMinSnapshot" INTEGER,
  ADD COLUMN "professionalNameSnapshot" TEXT,
  ADD COLUMN "professionalLastNameSnapshot" TEXT,
  ADD COLUMN "tenantIdSnapshot" INTEGER,
  ADD COLUMN "affiliationIdSnapshot" INTEGER,
  ADD COLUMN "snapshotStatus" "AppointmentSnapshotStatus" NOT NULL DEFAULT 'LEGACY_UNVERIFIED',
  ADD COLUMN "creationSource" "AppointmentCreationSource" NOT NULL DEFAULT 'LEGACY_UNKNOWN';

ALTER TABLE "Appointment"
  ADD CONSTRAINT "Appointment_verified_snapshot_complete"
  CHECK (
    "snapshotStatus" <> 'VERIFIED'
    OR (
      "serviceNameSnapshot" IS NOT NULL
      AND "serviceDescriptionSnapshot" IS NOT NULL
      AND "servicePriceSnapshot" IS NOT NULL
      AND "serviceCurrencySnapshot" IS NOT NULL
      AND "serviceDurationMinSnapshot" IS NOT NULL
      AND "professionalNameSnapshot" IS NOT NULL
      AND "tenantIdSnapshot" IS NOT NULL
      AND "affiliationIdSnapshot" IS NOT NULL
    )
  );
