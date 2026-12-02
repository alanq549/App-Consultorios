CREATE TABLE "PaymentAttemptResolutionAudit" (
  "id" SERIAL NOT NULL,
  "paymentAttemptId" TEXT NOT NULL,
  "paymentIntentId" TEXT NOT NULL,
  "actorUserId" INTEGER NOT NULL,
  "action" TEXT NOT NULL,
  "evidence" TEXT NOT NULL,
  "occurredAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PaymentAttemptResolutionAudit_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PaymentAttemptResolutionAudit_paymentAttemptId_fkey" FOREIGN KEY ("paymentAttemptId") REFERENCES "PaymentAttempt"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PaymentAttemptResolutionAudit_paymentIntentId_fkey" FOREIGN KEY ("paymentIntentId") REFERENCES "PaymentIntent"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PaymentAttemptResolutionAudit_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "PaymentAttemptResolutionAudit_paymentAttemptId_occurredAt_idx" ON "PaymentAttemptResolutionAudit"("paymentAttemptId", "occurredAt");
CREATE INDEX "PaymentAttemptResolutionAudit_paymentIntentId_occurredAt_idx" ON "PaymentAttemptResolutionAudit"("paymentIntentId", "occurredAt");

CREATE FUNCTION prevent_payment_attempt_resolution_audit_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'PaymentAttemptResolutionAudit is append-only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "PaymentAttemptResolutionAudit_append_only"
  BEFORE UPDATE OR DELETE ON "PaymentAttemptResolutionAudit"
  FOR EACH ROW EXECUTE FUNCTION prevent_payment_attempt_resolution_audit_mutation();

CREATE TRIGGER "PaymentAttemptResolutionAudit_no_truncate"
  BEFORE TRUNCATE ON "PaymentAttemptResolutionAudit"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_payment_attempt_resolution_audit_mutation();
