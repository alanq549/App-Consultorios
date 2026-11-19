-- Fase 7 / Misión 1 — Participante XOR, Idempotencia de Invitados y Retención Guest (D0-1, D0-2, D0-12)
--
-- Cambios:
--   1. Preflight obligatorio: Clasifica las filas de Appointment existentes. Aborta de forma fail-closed
--      si existen filas inválidas (ambos IDs o ningún ID) sin un mapping previo revisado y aprobado,
--      o si existen claves foráneas huérfanas hacia ClientProfile o GuestClient.
--   2. Modificar las claves foráneas `clientProfileId` y `guestId` en `Appointment` para usar
--      `ON DELETE RESTRICT` (D0-1). El borrado físico de perfiles con citas referenciadas falla; la
--      anonimización in-place conserva la fila y la relación.
--   3. Constraint CHECK XOR `Appointment_participant_xor_check`: garantiza a nivel de base de datos
--      que toda cita tiene exactamente un participante: `clientProfileId XOR guestId`.
--   4. Tabla `GuestIdempotencyRecord`: soporte al protocolo de idempotencia distribuida (D0-2) con
--      clave `(tenantId, operation, keyHash)` única y soporte de takeover atómico.
--   5. Tablas del ciclo de vida de retención de invitados (D0-12):
--      - `GuestRetention`: estado de retención 1 a 1 con GuestClient, control de lease y backoff.
--      - `GuestRetentionHoldEvent`: registro append-only de suspensiones (HOLD/RELEASE) legales.
--      - `GuestRetentionJobAudit`: registro append-only de auditoría de reintentos manuales.
--
-- Rollback:
--   DROP TABLE IF EXISTS "GuestRetentionJobAudit";
--   DROP TABLE IF EXISTS "GuestRetentionHoldEvent";
--   DROP TABLE IF EXISTS "GuestRetention";
--   DROP TABLE IF EXISTS "GuestIdempotencyRecord";
--   DROP TYPE IF EXISTS "GuestIdempotencyState";
--   DROP TYPE IF EXISTS "GuestRetentionHoldAction";
--   DROP TYPE IF EXISTS "GuestRetentionStatus";
--   ALTER TABLE "Appointment" DROP CONSTRAINT IF EXISTS "Appointment_participant_xor_check";
--   ALTER TABLE "Appointment" DROP CONSTRAINT IF EXISTS "Appointment_clientProfileId_fkey";
--   ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_clientProfileId_fkey"
--       FOREIGN KEY ("clientProfileId") REFERENCES "ClientProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;
--   ALTER TABLE "Appointment" DROP CONSTRAINT IF EXISTS "Appointment_guestId_fkey";
--   ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_guestId_fkey"
--       FOREIGN KEY ("guestId") REFERENCES "GuestClient"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 1. Preflight de conteos y FKs huérfanas (D0-1: abortar si queda una fila sin mapping)
DO $$
DECLARE
    both_ids INTEGER;
    neither_ids INTEGER;
    orphan_client INTEGER;
    orphan_guest INTEGER;
    sample_both TEXT;
    sample_neither TEXT;
BEGIN
    SELECT count(*) INTO both_ids
    FROM "Appointment"
    WHERE "clientProfileId" IS NOT NULL AND "guestId" IS NOT NULL;

    SELECT count(*) INTO neither_ids
    FROM "Appointment"
    WHERE "clientProfileId" IS NULL AND "guestId" IS NULL;

    IF both_ids > 0 THEN
        SELECT string_agg(id::text, ', ') INTO sample_both
        FROM (SELECT id FROM "Appointment" WHERE "clientProfileId" IS NOT NULL AND "guestId" IS NOT NULL LIMIT 10) s;
        RAISE EXCEPTION E'Misión 1 abortada: % cita(s) con clientProfileId y guestId simultáneos. Se requiere mapping auditado previo. Muestra IDs: %', both_ids, sample_both;
    END IF;

    IF neither_ids > 0 THEN
        SELECT string_agg(id::text, ', ') INTO sample_neither
        FROM (SELECT id FROM "Appointment" WHERE "clientProfileId" IS NULL AND "guestId" IS NULL LIMIT 10) s;
        RAISE EXCEPTION E'Misión 1 abortada: % cita(s) sin participante (ambos nulos). Se requiere mapping auditado previo. Muestra IDs: %', neither_ids, sample_neither;
    END IF;

    SELECT count(*) INTO orphan_client
    FROM "Appointment" a
    WHERE a."clientProfileId" IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM "ClientProfile" cp WHERE cp.id = a."clientProfileId");

    SELECT count(*) INTO orphan_guest
    FROM "Appointment" a
    WHERE a."guestId" IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM "GuestClient" gc WHERE gc.id = a."guestId");

    IF orphan_client > 0 OR orphan_guest > 0 THEN
        RAISE EXCEPTION 'Misión 1 abortada: se encontraron % FKs huérfanas de clientProfileId y % de guestId.', orphan_client, orphan_guest;
    END IF;
END $$;

-- 2. Actualizar FKs a ON DELETE RESTRICT (D0-1)
ALTER TABLE "Appointment" DROP CONSTRAINT IF EXISTS "Appointment_clientProfileId_fkey";
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_clientProfileId_fkey"
    FOREIGN KEY ("clientProfileId") REFERENCES "ClientProfile"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Appointment" DROP CONSTRAINT IF EXISTS "Appointment_guestId_fkey";
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_guestId_fkey"
    FOREIGN KEY ("guestId") REFERENCES "GuestClient"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- 3. Constraint CHECK XOR (D0-1)
ALTER TABLE "Appointment"
    ADD CONSTRAINT "Appointment_participant_xor_check"
    CHECK (
        ("clientProfileId" IS NOT NULL AND "guestId" IS NULL) OR
        ("clientProfileId" IS NULL AND "guestId" IS NOT NULL)
    ) NOT VALID;

ALTER TABLE "Appointment" VALIDATE CONSTRAINT "Appointment_participant_xor_check";

-- 4. Tipos ENUM para idempotencia y retención guest
CREATE TYPE "GuestRetentionStatus" AS ENUM ('PENDING', 'LEASED', 'ANONYMIZED', 'FAILED');
CREATE TYPE "GuestRetentionHoldAction" AS ENUM ('HOLD', 'RELEASE');
CREATE TYPE "GuestIdempotencyState" AS ENUM ('PROCESSING', 'COMPLETED');

-- 5. Tabla de idempotencia para reservas guest (D0-2)
CREATE TABLE "GuestIdempotencyRecord" (
    "id" SERIAL NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "operation" TEXT NOT NULL,
    "keyHash" TEXT NOT NULL,
    "payloadHash" TEXT NOT NULL,
    "payloadHashKeyVersion" INTEGER NOT NULL DEFAULT 1,
    "state" "GuestIdempotencyState" NOT NULL DEFAULT 'PROCESSING',
    "appointmentId" INTEGER,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GuestIdempotencyRecord_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "GuestIdempotencyRecord_tenantId_operation_keyHash_key"
    ON "GuestIdempotencyRecord"("tenantId", "operation", "keyHash");

CREATE INDEX "GuestIdempotencyRecord_expiresAt_idx"
    ON "GuestIdempotencyRecord"("expiresAt");

ALTER TABLE "GuestIdempotencyRecord" ADD CONSTRAINT "GuestIdempotencyRecord_appointmentId_fkey"
    FOREIGN KEY ("appointmentId") REFERENCES "Appointment"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;

-- 6. Tabla de ciclo de retención de datos de invitados (D0-12)
CREATE TABLE "GuestRetention" (
    "id" SERIAL NOT NULL,
    "guestId" INTEGER NOT NULL,
    "eligibleAt" TIMESTAMPTZ(3),
    "status" "GuestRetentionStatus" NOT NULL DEFAULT 'PENDING',
    "leaseToken" TEXT,
    "leaseUntil" TIMESTAMPTZ(3),
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMPTZ(3),
    "lastAttemptAt" TIMESTAMPTZ(3),
    "lastErrorCode" TEXT,
    "anonymizedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GuestRetention_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "GuestRetention_guestId_key" ON "GuestRetention"("guestId");
CREATE INDEX "GuestRetention_status_nextAttemptAt_idx" ON "GuestRetention"("status", "nextAttemptAt");

ALTER TABLE "GuestRetention" ADD CONSTRAINT "GuestRetention_guestId_fkey"
    FOREIGN KEY ("guestId") REFERENCES "GuestClient"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- 7. Tabla append-only de eventos de Legal Hold de retención guest (D0-12)
CREATE TABLE "GuestRetentionHoldEvent" (
    "id" SERIAL NOT NULL,
    "holdId" TEXT NOT NULL,
    "guestId" INTEGER NOT NULL,
    "action" "GuestRetentionHoldAction" NOT NULL,
    "actorRef" TEXT NOT NULL,
    "reasonCode" TEXT NOT NULL,
    "reasonText" TEXT,
    "occurredAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GuestRetentionHoldEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "GuestRetentionHoldEvent_guestId_idx" ON "GuestRetentionHoldEvent"("guestId");
CREATE INDEX "GuestRetentionHoldEvent_holdId_idx" ON "GuestRetentionHoldEvent"("holdId");

ALTER TABLE "GuestRetentionHoldEvent" ADD CONSTRAINT "GuestRetentionHoldEvent_guestId_fkey"
    FOREIGN KEY ("guestId") REFERENCES "GuestClient"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- 8. Tabla append-only de auditoría de jobs y reactivaciones (D0-12)
CREATE TABLE "GuestRetentionJobAudit" (
    "id" SERIAL NOT NULL,
    "guestId" INTEGER NOT NULL,
    "action" TEXT NOT NULL,
    "actorRef" TEXT NOT NULL,
    "reasonCode" TEXT NOT NULL,
    "reasonText" TEXT,
    "occurredAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "previousAttemptCount" INTEGER NOT NULL,

    CONSTRAINT "GuestRetentionJobAudit_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "GuestRetentionJobAudit_guestId_idx" ON "GuestRetentionJobAudit"("guestId");

ALTER TABLE "GuestRetentionJobAudit" ADD CONSTRAINT "GuestRetentionJobAudit_guestId_fkey"
    FOREIGN KEY ("guestId") REFERENCES "GuestClient"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- 9. Backfill auditado de registros de retención para GuestClient preexistentes (D0-12)
-- Inicializa eligibleAt derivando MAX(endsAt) + 24 meses de sus citas.
INSERT INTO "GuestRetention" ("guestId", "eligibleAt", "status", "createdAt", "updatedAt")
SELECT 
    g.id AS "guestId",
    CASE 
        WHEN max_dates."maxEndsAt" IS NOT NULL THEN (max_dates."maxEndsAt" + interval '24 months')
        ELSE NULL
    END AS "eligibleAt",
    'PENDING'::"GuestRetentionStatus" AS "status",
    clock_timestamp() AS "createdAt",
    clock_timestamp() AS "updatedAt"
FROM "GuestClient" g
LEFT JOIN (
    SELECT "guestId", MAX("endsAt") AS "maxEndsAt"
    FROM "Appointment"
    WHERE "guestId" IS NOT NULL AND "endsAt" IS NOT NULL
    GROUP BY "guestId"
) max_dates ON max_dates."guestId" = g.id
ON CONFLICT ("guestId") DO NOTHING;

