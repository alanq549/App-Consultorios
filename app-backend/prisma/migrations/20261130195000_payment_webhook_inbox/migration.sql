CREATE TABLE "PaymentWebhookInbox" (
  "id" SERIAL NOT NULL,
  "provider" TEXT NOT NULL,
  "eventId" TEXT NOT NULL,
  "providerPaymentId" TEXT NOT NULL,
  "connectionId" TEXT NOT NULL,
  "requestId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "payloadHash" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'RECEIVED',
  "lastErrorCode" TEXT,
  "receivedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "processedAt" TIMESTAMPTZ(3),
  CONSTRAINT "PaymentWebhookInbox_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PaymentWebhookInbox_provider_eventId_key"
  ON "PaymentWebhookInbox"("provider", "eventId");
CREATE INDEX "PaymentWebhookInbox_status_receivedAt_idx"
  ON "PaymentWebhookInbox"("status", "receivedAt");
CREATE INDEX "PaymentWebhookInbox_providerPaymentId_idx"
  ON "PaymentWebhookInbox"("providerPaymentId");

CREATE UNIQUE INDEX "PaymentAttempt_provider_providerPaymentId_key"
  ON "PaymentAttempt"("provider", "providerPaymentId");
CREATE UNIQUE INDEX "PaymentAttempt_externalReference_key"
  ON "PaymentAttempt"("externalReference");
