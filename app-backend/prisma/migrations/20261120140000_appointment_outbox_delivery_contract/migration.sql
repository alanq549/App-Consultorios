CREATE TYPE "AppointmentOutboxStatus" AS ENUM ('PENDING', 'LEASED', 'DELIVERED', 'DEAD');
CREATE TYPE "OutboxAttemptOutcome" AS ENUM ('STARTED', 'SUCCEEDED', 'FAILED', 'ABANDONED');
CREATE TYPE "OutboxRedriveAction" AS ENUM ('REDRIVE', 'KEEP_DEAD', 'REQUEST_POLICY_CHANGE');

ALTER TABLE "Notification" ADD COLUMN "sourceEventId" UUID;
CREATE UNIQUE INDEX "Notification_sourceEventId_userId_key" ON "Notification"("sourceEventId", "userId");

ALTER TABLE "Appointment" ADD COLUMN "lifecycleVersion" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "AppointmentOutboxEvent"
  ADD COLUMN "eventId" UUID NOT NULL DEFAULT gen_random_uuid(),
  ADD COLUMN "aggregateId" INTEGER,
  ADD COLUMN "aggregateVersion" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "eventOrdinal" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "status" "AppointmentOutboxStatus" NOT NULL DEFAULT 'PENDING',
  ADD COLUMN "attemptCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "totalAttemptCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "deliveryGeneration" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "redriveCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "nextAttemptAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "leaseToken" UUID,
  ADD COLUMN "leaseUntil" TIMESTAMPTZ(3),
  ADD COLUMN "deliveredAt" TIMESTAMPTZ(3),
  ADD COLUMN "deadLetterAt" TIMESTAMPTZ(3),
  ADD COLUMN "lastErrorCode" TEXT;

UPDATE "AppointmentOutboxEvent"
SET "aggregateId" = ("payload"->>'appointmentId')::INTEGER,
    "status" = CASE WHEN "processedAt" IS NULL THEN 'PENDING'::"AppointmentOutboxStatus" ELSE 'DELIVERED'::"AppointmentOutboxStatus" END,
    "deliveredAt" = "processedAt",
    "attemptCount" = "attempts",
    "totalAttemptCount" = "attempts";

ALTER TABLE "AppointmentOutboxEvent"
  ALTER COLUMN "aggregateId" SET NOT NULL,
  ALTER COLUMN "eventId" DROP DEFAULT;

CREATE UNIQUE INDEX "AppointmentOutboxEvent_eventId_key" ON "AppointmentOutboxEvent"("eventId");
CREATE UNIQUE INDEX "AppointmentOutboxEvent_aggregateId_aggregateVersion_eventType_key"
  ON "AppointmentOutboxEvent"("aggregateId", "aggregateVersion", "eventType");
CREATE UNIQUE INDEX "AppointmentOutboxEvent_aggregateId_aggregateVersion_eventOrdinal_key"
  ON "AppointmentOutboxEvent"("aggregateId", "aggregateVersion", "eventOrdinal");
CREATE INDEX "AppointmentOutboxEvent_status_nextAttemptAt_createdAt_idx"
  ON "AppointmentOutboxEvent"("status", "nextAttemptAt", "createdAt");
CREATE INDEX "AppointmentOutboxEvent_order_status_idx"
  ON "AppointmentOutboxEvent"("aggregateId", "aggregateVersion", "eventOrdinal", "status");

ALTER TABLE "AppointmentOutboxEvent" DROP COLUMN "attempts";
DROP INDEX "AppointmentOutboxEvent_processedAt_createdAt_id_idx";

CREATE TABLE "OutboxAttempt" (
  "id" SERIAL NOT NULL,
  "eventId" UUID NOT NULL,
  "deliveryGeneration" INTEGER NOT NULL,
  "attemptNumber" INTEGER NOT NULL,
  "startedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finishedAt" TIMESTAMPTZ(3),
  "outcome" "OutboxAttemptOutcome" NOT NULL DEFAULT 'STARTED',
  "errorCode" TEXT,
  CONSTRAINT "OutboxAttempt_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "OutboxAttempt_eventId_deliveryGeneration_attemptNumber_key"
  ON "OutboxAttempt"("eventId", "deliveryGeneration", "attemptNumber");
CREATE INDEX "OutboxAttempt_eventId_startedAt_idx" ON "OutboxAttempt"("eventId", "startedAt");
ALTER TABLE "OutboxAttempt" ADD CONSTRAINT "OutboxAttempt_eventId_fkey"
  FOREIGN KEY ("eventId") REFERENCES "AppointmentOutboxEvent"("eventId") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "OutboxRedriveAudit" (
  "id" SERIAL NOT NULL,
  "eventId" UUID NOT NULL,
  "auditSequence" INTEGER NOT NULL,
  "action" "OutboxRedriveAction" NOT NULL,
  "redriveNumber" INTEGER,
  "actorRef" TEXT NOT NULL,
  "reasonCode" TEXT NOT NULL,
  "reasonText" TEXT,
  "evidence" JSONB,
  "occurredAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OutboxRedriveAudit_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "OutboxRedriveAudit_eventId_auditSequence_key"
  ON "OutboxRedriveAudit"("eventId", "auditSequence");
CREATE UNIQUE INDEX "OutboxRedriveAudit_eventId_redriveNumber_key"
  ON "OutboxRedriveAudit"("eventId", "redriveNumber");
CREATE INDEX "OutboxRedriveAudit_eventId_occurredAt_idx"
  ON "OutboxRedriveAudit"("eventId", "occurredAt");
ALTER TABLE "OutboxRedriveAudit" ADD CONSTRAINT "OutboxRedriveAudit_eventId_fkey"
  FOREIGN KEY ("eventId") REFERENCES "AppointmentOutboxEvent"("eventId") ON DELETE RESTRICT ON UPDATE CASCADE;
