CREATE TABLE "AppointmentPaymentTransition" (
  "id" SERIAL NOT NULL,
  "appointmentId" INTEGER NOT NULL,
  "action" TEXT NOT NULL DEFAULT 'TRANSITION',
  "fromStatus" "PaymentStatus",
  "toStatus" "PaymentStatus",
  "actorType" TEXT NOT NULL DEFAULT 'USER',
  "actorRef" TEXT NOT NULL,
  "reasonCode" TEXT,
  "commandId" TEXT,
  "occurredAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AppointmentPaymentTransition_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AppointmentPaymentTransition_appointmentId_fkey"
    FOREIGN KEY ("appointmentId") REFERENCES "Appointment"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "AppointmentPaymentTransition_action_check" CHECK (
    ("action" = 'TRANSITION' AND "fromStatus" IS NOT NULL AND "toStatus" IS NOT NULL AND "reasonCode" IS NOT NULL AND "commandId" IS NOT NULL)
    OR ("action" = 'READ' AND "fromStatus" IS NULL AND "toStatus" IS NULL AND "reasonCode" IS NULL AND "commandId" IS NULL)
  ),
  CONSTRAINT "AppointmentPaymentTransition_actorType_check" CHECK ("actorType" IN ('USER', 'SYSTEM'))
);

CREATE UNIQUE INDEX "AppointmentPaymentTransition_appointmentId_commandId_key"
  ON "AppointmentPaymentTransition"("appointmentId", "commandId");
CREATE INDEX "AppointmentPaymentTransition_appointmentId_occurredAt_idx"
  ON "AppointmentPaymentTransition"("appointmentId", "occurredAt");
CREATE INDEX "AppointmentPaymentTransition_actorRef_occurredAt_idx"
  ON "AppointmentPaymentTransition"("actorRef", "occurredAt");

CREATE FUNCTION prevent_appointment_payment_transition_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'AppointmentPaymentTransition is append-only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "AppointmentPaymentTransition_append_only"
  BEFORE UPDATE OR DELETE ON "AppointmentPaymentTransition"
  FOR EACH ROW EXECUTE FUNCTION prevent_appointment_payment_transition_mutation();

CREATE TRIGGER "AppointmentPaymentTransition_no_truncate"
  BEFORE TRUNCATE ON "AppointmentPaymentTransition"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_appointment_payment_transition_mutation();
