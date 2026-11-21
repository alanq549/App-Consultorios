CREATE TABLE "AppointmentOutboxEvent" (
    "id" SERIAL NOT NULL,
    "eventType" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMPTZ(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "AppointmentOutboxEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AppointmentOutboxEvent_processedAt_createdAt_id_idx"
ON "AppointmentOutboxEvent"("processedAt", "createdAt", "id");
