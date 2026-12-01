-- Add guestAccessTokenHash to BookingHold and create PayeeConnection, CollectionPolicy, PaymentIntent, PaymentAttempt

ALTER TABLE "BookingHold"
  ADD COLUMN IF NOT EXISTS "guestAccessTokenHash" TEXT;

CREATE TABLE IF NOT EXISTS "PayeeConnection" (
  "id" TEXT NOT NULL,
  "payeeScope" "BookingHoldPayeeScope" NOT NULL,
  "payeeId" INTEGER NOT NULL,
  "tenantId" INTEGER,
  "provider" TEXT NOT NULL,
  "merchantId" TEXT NOT NULL,
  "secretVaultRef" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "scopes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "environment" TEXT NOT NULL DEFAULT 'TEST',
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "PayeeConnection_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "PayeeConnection_payeeScope_payeeId_provider_environment_status_idx"
  ON "PayeeConnection"("payeeScope", "payeeId", "provider", "environment", "status");

CREATE TABLE IF NOT EXISTS "CollectionPolicy" (
  "id" TEXT NOT NULL,
  "tenantId" INTEGER NOT NULL,
  "serviceId" INTEGER,
  "affiliationId" INTEGER,
  "professionalProfileId" INTEGER,
  "precedence" TEXT NOT NULL,
  "policyType" TEXT NOT NULL,
  "policyVersion" INTEGER NOT NULL DEFAULT 1,
  "payeeScope" "BookingHoldPayeeScope" NOT NULL,
  "payeeId" INTEGER NOT NULL,
  "payeeConnectionId" TEXT NOT NULL,
  "effectiveFrom" TIMESTAMPTZ(3) NOT NULL,
  "effectiveTo" TIMESTAMPTZ(3),
  "approvedByActorRef" TEXT,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "CollectionPolicy_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CollectionPolicy_payeeConnectionId_fkey"
    FOREIGN KEY ("payeeConnectionId") REFERENCES "PayeeConnection"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "CollectionPolicy_tenantId_isActive_effectiveFrom_idx"
  ON "CollectionPolicy"("tenantId", "isActive", "effectiveFrom");

CREATE INDEX IF NOT EXISTS "CollectionPolicy_serviceId_tenantId_isActive_idx"
  ON "CollectionPolicy"("serviceId", "tenantId", "isActive");

CREATE INDEX IF NOT EXISTS "CollectionPolicy_affiliationId_professionalProfileId_isActive_idx"
  ON "CollectionPolicy"("affiliationId", "professionalProfileId", "isActive");

CREATE TABLE IF NOT EXISTS "PaymentIntent" (
  "id" TEXT NOT NULL,
  "bookingHoldId" TEXT,
  "appointmentId" INTEGER,
  "tenantId" INTEGER NOT NULL,
  "payeeScope" "BookingHoldPayeeScope" NOT NULL,
  "payeeId" INTEGER NOT NULL,
  "amount" DECIMAL(10, 2) NOT NULL,
  "currency" TEXT NOT NULL,
  "eligibilityStatus" TEXT NOT NULL DEFAULT 'OPEN',
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "PaymentIntent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PaymentIntent_bookingHoldId_fkey"
    FOREIGN KEY ("bookingHoldId") REFERENCES "BookingHold"("id")
    ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "PaymentIntent_bookingHoldId_key"
  ON "PaymentIntent"("bookingHoldId");

CREATE TABLE IF NOT EXISTS "PaymentAttempt" (
  "id" TEXT NOT NULL,
  "paymentIntentId" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "providerPaymentId" TEXT,
  "providerPreferenceId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'CREATING',
  "approvedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "PaymentAttempt_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PaymentAttempt_paymentIntentId_fkey"
    FOREIGN KEY ("paymentIntentId") REFERENCES "PaymentIntent"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "PaymentAttempt_paymentIntentId_createdAt_idx"
  ON "PaymentAttempt"("paymentIntentId", "createdAt");

CREATE INDEX IF NOT EXISTS "PaymentAttempt_providerPaymentId_idx"
  ON "PaymentAttempt"("providerPaymentId");
