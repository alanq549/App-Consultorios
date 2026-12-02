CREATE TYPE "NotificationInboxStatus" AS ENUM ('PROCESSED', 'QUARANTINED');
CREATE TYPE "NotificationAudienceScope" AS ENUM ('TENANT', 'PERSONAL', 'GLOBAL');
CREATE TYPE "NotificationProducerEventStatus" AS ENUM ('PENDING', 'LEASED', 'DELIVERED', 'DEAD');
CREATE TYPE "NotificationChannel" AS ENUM ('EMAIL');
CREATE TYPE "NotificationDeliveryStatus" AS ENUM ('PENDING', 'LEASED', 'DELIVERED', 'DEAD', 'SUPPRESSED');

ALTER TABLE "Notification" ADD COLUMN "tenantIdSnapshot" INTEGER;
CREATE INDEX "Notification_userId_createdAt_id_idx" ON "Notification"("userId", "createdAt", "id");

CREATE TABLE "NotificationEventInbox" (
  "id" SERIAL NOT NULL,
  "consumerName" TEXT NOT NULL,
  "eventId" UUID NOT NULL,
  "eventType" TEXT NOT NULL,
  "eventVersion" INTEGER NOT NULL DEFAULT 1,
  "status" "NotificationInboxStatus" NOT NULL DEFAULT 'PROCESSED',
  "errorCode" TEXT,
  "receivedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "processedAt" TIMESTAMPTZ(3),
  CONSTRAINT "NotificationEventInbox_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "NotificationEventInbox_consumerName_eventId_key" ON "NotificationEventInbox"("consumerName", "eventId");
CREATE INDEX "NotificationEventInbox_status_receivedAt_idx" ON "NotificationEventInbox"("status", "receivedAt");

CREATE TABLE "NotificationProducerEvent" (
  "id" SERIAL NOT NULL,
  "eventId" UUID NOT NULL DEFAULT gen_random_uuid(),
  "eventType" TEXT NOT NULL,
  "eventVersion" INTEGER NOT NULL DEFAULT 2,
  "audienceScope" "NotificationAudienceScope" NOT NULL,
  "tenantIdSnapshot" INTEGER,
  "payload" JSONB NOT NULL,
  "status" "NotificationProducerEventStatus" NOT NULL DEFAULT 'PENDING',
  "attemptCount" INTEGER NOT NULL DEFAULT 0,
  "generation" INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "leaseToken" UUID,
  "leaseUntil" TIMESTAMPTZ(3),
  "deliveredAt" TIMESTAMPTZ(3),
  "deadLetterAt" TIMESTAMPTZ(3),
  "lastErrorCode" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "NotificationProducerEvent_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "NotificationProducerEvent_eventId_key" ON "NotificationProducerEvent"("eventId");
CREATE INDEX "NotificationProducerEvent_status_nextAttemptAt_createdAt_idx" ON "NotificationProducerEvent"("status", "nextAttemptAt", "createdAt");

CREATE TABLE "NotificationPreference" (
  "id" SERIAL NOT NULL,
  "userId" INTEGER NOT NULL,
  "channel" "NotificationChannel" NOT NULL,
  "type" "NotificationType" NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "consentAt" TIMESTAMPTZ(3),
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "NotificationPreference_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "NotificationPreference_userId_channel_type_key" ON "NotificationPreference"("userId", "channel", "type");
CREATE INDEX "NotificationPreference_userId_channel_idx" ON "NotificationPreference"("userId", "channel");
ALTER TABLE "NotificationPreference" ADD CONSTRAINT "NotificationPreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "NotificationDelivery" (
  "id" SERIAL NOT NULL,
  "sourceEventId" UUID NOT NULL,
  "userId" INTEGER NOT NULL,
  "notificationId" INTEGER NOT NULL,
  "channel" "NotificationChannel" NOT NULL,
  "template" TEXT NOT NULL,
  "templateVersion" INTEGER NOT NULL DEFAULT 1,
  "status" "NotificationDeliveryStatus" NOT NULL DEFAULT 'PENDING',
  "attemptCount" INTEGER NOT NULL DEFAULT 0,
  "generation" INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "leaseToken" UUID,
  "leaseUntil" TIMESTAMPTZ(3),
  "deliveredAt" TIMESTAMPTZ(3),
  "lastErrorCode" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "NotificationDelivery_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "NotificationDelivery_sourceEventId_userId_channel_templateVersion_key" ON "NotificationDelivery"("sourceEventId", "userId", "channel", "templateVersion");
CREATE INDEX "NotificationDelivery_status_nextAttemptAt_idx" ON "NotificationDelivery"("status", "nextAttemptAt");
ALTER TABLE "NotificationDelivery" ADD CONSTRAINT "NotificationDelivery_notificationId_fkey" FOREIGN KEY ("notificationId") REFERENCES "Notification"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "NotificationDeliveryAttempt" (
  "id" SERIAL NOT NULL,
  "deliveryId" INTEGER NOT NULL,
  "generation" INTEGER NOT NULL DEFAULT 0,
  "attempt" INTEGER NOT NULL,
  "outcome" TEXT NOT NULL,
  "errorCode" TEXT,
  "startedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finishedAt" TIMESTAMPTZ(3),
  CONSTRAINT "NotificationDeliveryAttempt_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "NotificationDeliveryAttempt_deliveryId_generation_attempt_key" ON "NotificationDeliveryAttempt"("deliveryId", "generation", "attempt");
CREATE INDEX "NotificationDeliveryAttempt_deliveryId_startedAt_idx" ON "NotificationDeliveryAttempt"("deliveryId", "startedAt");
ALTER TABLE "NotificationDeliveryAttempt" ADD CONSTRAINT "NotificationDeliveryAttempt_deliveryId_fkey" FOREIGN KEY ("deliveryId") REFERENCES "NotificationDelivery"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "NotificationRedriveAudit" (
  "id" SERIAL NOT NULL,
  "targetType" TEXT NOT NULL,
  "targetId" TEXT NOT NULL,
  "generation" INTEGER NOT NULL,
  "actorRef" TEXT NOT NULL,
  "reasonCode" TEXT NOT NULL,
  "reasonText" TEXT,
  "occurredAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "NotificationRedriveAudit_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "NotificationRedriveAudit_targetType_targetId_generation_key" ON "NotificationRedriveAudit"("targetType", "targetId", "generation");
CREATE INDEX "NotificationRedriveAudit_targetType_targetId_occurredAt_idx" ON "NotificationRedriveAudit"("targetType", "targetId", "occurredAt");
