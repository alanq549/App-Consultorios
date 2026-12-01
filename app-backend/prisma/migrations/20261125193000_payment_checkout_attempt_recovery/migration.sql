ALTER TABLE "PaymentIntent"
  ADD COLUMN "affiliationId" INTEGER,
  ADD COLUMN "professionalProfileId" INTEGER,
  ADD COLUMN "provider" TEXT,
  ADD COLUMN "merchantConnectionRef" TEXT,
  ADD COLUMN "collectionPolicyType" TEXT,
  ADD COLUMN "collectionPolicyPrecedence" TEXT,
  ADD COLUMN "collectionPolicyVersion" INTEGER,
  ADD COLUMN "collectionAccountId" TEXT,
  ADD COLUMN "collectionEffectiveFrom" TIMESTAMPTZ(3),
  ADD COLUMN "collectionEffectiveTo" TIMESTAMPTZ(3),
  ADD COLUMN "collectionApprovedByActor" TEXT,
  ADD COLUMN "expiresAt" TIMESTAMPTZ(3),
  ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "PaymentAttempt"
  ADD COLUMN "idempotencyKey" TEXT,
  ADD COLUMN "requestFingerprint" TEXT,
  ADD COLUMN "externalReference" TEXT,
  ADD COLUMN "checkoutUrl" TEXT,
  ADD COLUMN "sanitizedErrorCode" TEXT;

CREATE UNIQUE INDEX "PaymentAttempt_idempotencyKey_key"
  ON "PaymentAttempt"("idempotencyKey");
