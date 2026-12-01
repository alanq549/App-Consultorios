-- Payments — Misión 3: BookingHold persistence y garantía de no solapamiento por GiST (D-PAY-2)

-- 1. Crear tipos enum
CREATE TYPE "BookingHoldStatus" AS ENUM ('HELD', 'EXPIRY_PENDING', 'EXPIRED', 'CONSUMED');
CREATE TYPE "BookingHoldPayeeScope" AS ENUM ('TENANT', 'PROFESSIONAL');

-- 2. Crear tabla BookingHold
CREATE TABLE "BookingHold" (
    "id" TEXT NOT NULL,
    "professionalProfileId" INTEGER NOT NULL,
    "serviceId" INTEGER NOT NULL,
    "civilDate" TEXT NOT NULL,
    "appointmentDate" TIMESTAMPTZ(3) NOT NULL,
    "startMin" INTEGER NOT NULL,
    "endMin" INTEGER NOT NULL,
    "timeZone" TEXT NOT NULL,
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "endsAt" TIMESTAMPTZ(3) NOT NULL,

    "serviceNameSnapshot" TEXT NOT NULL,
    "serviceDescriptionSnapshot" TEXT NOT NULL,
    "servicePriceSnapshot" DECIMAL(10,2) NOT NULL,
    "serviceCurrencySnapshot" TEXT NOT NULL,
    "serviceDurationMinSnapshot" INTEGER NOT NULL,
    "snapshotStatus" TEXT NOT NULL DEFAULT 'VERIFIED',

    "payeeScope" "BookingHoldPayeeScope" NOT NULL,
    "payeeId" INTEGER NOT NULL,
    "tenantId" INTEGER,
    "affiliationId" INTEGER,
    "collectionPolicyType" TEXT NOT NULL,
    "collectionPolicyPrecedence" TEXT NOT NULL,
    "collectionPolicyVersion" INTEGER NOT NULL,
    "collectionAccountId" TEXT NOT NULL,
    "collectionEffectiveFrom" TIMESTAMPTZ(3) NOT NULL,
    "collectionEffectiveTo" TIMESTAMPTZ(3),
    "collectionApprovedByActor" TEXT,

    "clientUserId" INTEGER,
    "idempotencyKey" TEXT,
    "status" "BookingHoldStatus" NOT NULL DEFAULT 'HELD',
    "heldExpiresAt" TIMESTAMPTZ(3) NOT NULL,
    "expiryPendingUntil" TIMESTAMPTZ(3) NOT NULL,
    "consumedAt" TIMESTAMPTZ(3),
    "releasedAt" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "BookingHold_pkey" PRIMARY KEY ("id")
);

-- 3. Crear tabla BookingHoldTransition (auditoría append-only)
CREATE TABLE "BookingHoldTransition" (
    "id" SERIAL NOT NULL,
    "holdId" TEXT NOT NULL,
    "fromStatus" "BookingHoldStatus",
    "toStatus" "BookingHoldStatus" NOT NULL,
    "action" TEXT NOT NULL DEFAULT 'TRANSITION',
    "actorType" TEXT NOT NULL DEFAULT 'SYSTEM',
    "actorRef" TEXT NOT NULL DEFAULT 'system',
    "commandId" TEXT,
    "reasonCode" TEXT,
    "occurredAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BookingHoldTransition_pkey" PRIMARY KEY ("id")
);

-- 4. Foreign Keys
ALTER TABLE "BookingHold" ADD CONSTRAINT "BookingHold_professionalProfileId_fkey"
    FOREIGN KEY ("professionalProfileId") REFERENCES "ProfessionalProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "BookingHold" ADD CONSTRAINT "BookingHold_serviceId_fkey"
    FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "BookingHoldTransition" ADD CONSTRAINT "BookingHoldTransition_holdId_fkey"
    FOREIGN KEY ("holdId") REFERENCES "BookingHold"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 5. Índices de consulta y de expiración
CREATE INDEX "BookingHold_professionalProfileId_startsAt_endsAt_idx" ON "BookingHold"("professionalProfileId", "startsAt", "endsAt");
CREATE INDEX "BookingHold_status_heldExpiresAt_idx" ON "BookingHold"("status", "heldExpiresAt");
CREATE INDEX "BookingHold_status_expiryPendingUntil_idx" ON "BookingHold"("status", "expiryPendingUntil");
CREATE INDEX "BookingHoldTransition_holdId_occurredAt_idx" ON "BookingHoldTransition"("holdId", "occurredAt");

-- 6. Invariante de instantes válidos
ALTER TABLE "BookingHold"
    ADD CONSTRAINT "BookingHold_instants_order_check"
    CHECK ("startsAt" < "endsAt");

-- 7. Garantía de exclusión GiST de PostgreSQL contra solapamiento de holds activos (D-PAY-2)
-- Excluye intervalos semiabiertos [startsAt, endsAt) para el mismo professionalProfileId
-- mientras el estado sea HELD o EXPIRY_PENDING.
ALTER TABLE "BookingHold"
    ADD CONSTRAINT "BookingHold_no_overlap_per_professional"
    EXCLUDE USING gist (
        "professionalProfileId" WITH =,
        tstzrange("startsAt", "endsAt", '[)') WITH &&
    )
    WHERE ("status" IN ('HELD', 'EXPIRY_PENDING')
           AND "startsAt" IS NOT NULL
           AND "endsAt" IS NOT NULL);
