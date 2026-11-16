-- Fase 6 / Misión 1 — Semántica temporal: zona IANA e instantes UTC autoritativos (D0-1/D0-8)
--
-- Cambios de esquema:
--   * ProfessionalProfile.timeZone (TEXT, NULL) — zona IANA de la agenda. NO se backfillea con un
--     default: `NULL` = "no configurada" y bloquea disponibilidad/reservas hasta que el titular la
--     fije por el endpoint dedicado. No se usa UTC ni la zona del host como fallback.
--   * Appointment.timeZone (TEXT, NULL), startsAt/endsAt (TIMESTAMPTZ(3), NULL) — instantes UTC
--     autoritativos y snapshot de zona con el que se reservó.
--
-- Backfill (mapping aprobado D0-1): cada cita histórica se interpreta EXACTAMENTE como el contrato
-- pre-Fase-6, es decir, fecha civil a medianoche UTC + minutos locales tratados como UTC:
--     startsAt = (date + startMin min) AT TIME ZONE 'UTC'
--     endsAt   = (date + endMin   min) AT TIME ZONE 'UTC'
--     timeZone = 'UTC'
-- No se recalcula con la zona profesional (aún sin configurar) ni se reinterpretan históricos.
--
-- Conteo esperado (dry-run):
--   SELECT count(*) FROM "Appointment" WHERE "startsAt" IS NULL;                  -- antes: N ; después: 0 (si todas canónicas)
--   SELECT count(*) FROM "Appointment" WHERE "date" <> date_trunc('day', "date"); -- filas no canónicas: deben quedar sin backfill
-- Reconciliación: toda fila con `date` a medianoche UTC obtiene `timeZone/startsAt/endsAt`. Las
-- filas con `date` no canónico se EXCLUYEN y requieren resolución manual (no se infieren).
--
-- Rollback:
--   ALTER TABLE "Appointment" DROP COLUMN "endsAt";
--   ALTER TABLE "Appointment" DROP COLUMN "startsAt";
--   ALTER TABLE "Appointment" DROP COLUMN "timeZone";
--   ALTER TABLE "ProfessionalProfile" DROP COLUMN "timeZone";

-- AlterTable
ALTER TABLE "ProfessionalProfile" ADD COLUMN "timeZone" TEXT;

-- AlterTable
ALTER TABLE "Appointment" ADD COLUMN "timeZone" TEXT,
ADD COLUMN "startsAt" TIMESTAMPTZ(3),
ADD COLUMN "endsAt" TIMESTAMPTZ(3);

-- Backfill (mapping aprobado D0-1) — solo filas canónicas (`date` a medianoche UTC)
UPDATE "Appointment"
SET
    "timeZone" = 'UTC',
    "startsAt" = ("date" + ("startMin" * INTERVAL '1 minute')) AT TIME ZONE 'UTC',
    "endsAt"   = ("date" + ("endMin"   * INTERVAL '1 minute')) AT TIME ZONE 'UTC'
WHERE "startsAt" IS NULL
  AND "date" = date_trunc('day', "date");
