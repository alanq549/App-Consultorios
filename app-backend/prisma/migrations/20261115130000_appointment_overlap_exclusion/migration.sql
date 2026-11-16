-- Fase 6 / Misión 5 — Garantía transaccional contra reservas solapadas (D0-5)
--
-- Cambios:
--   1. Habilitar `btree_gist` (necesario para el operador `=` de una columna escalar en un índice
--      GiST). El operador `&&` sobre `tstzrange` ya viene del núcleo (range_ops) y no requiere
--      extensión.
--   2. Reportar y ABORTAR si ya existen intervalos activos solapados del mismo profesional o
--      rangos inválidos. La migración NO borra ni cancela datos automáticamente: exige resolución
--      manual explícita antes de aplicar la garantía.
--   3. Retirar la unicidad legacy `@@unique([professionalProfileId, date, startMin])`. De lo
--      contrario una cita `CANCELLED` seguiría bloqueando ese inicio aunque la constraint parcial
--      la excluya (no se podría reservar el mismo inicio cancelado).
--   4. Invariante de rango: cuando existen los instantes autoritativos, `startsAt < endsAt`.
--   5. Constraint `EXCLUDE USING gist` sobre el profesional y `tstzrange(startsAt, endsAt, '[)')`,
--      parcial para `status <> 'CANCELLED'` Y con instantes autoritativos presentes. La garantía es
--      de base de datos y cubre cualquier ruta de escritura: no depende del mismo `serviceId`, del
--      tenant ni del código de aplicación. Intervalos semiabiertos `[start, end)`: slots adyacentes
--      son válidos.
--
--      El guardián `startsAt/endsAt IS NOT NULL` es imprescindible: `tstzrange(NULL, NULL, '[)')`
--      es el rango ilimitado `(,)`, que solaparía con todas las citas del profesional. Las filas
--      sin instantes (legacy/irresolubles) se persisten a propósito y se arbitran *fail-closed* en
--      la capa de aplicación; no deben quedar gobernadas por esta constraint de rangos.
--
-- Rollback:
--   ALTER TABLE "Appointment" DROP CONSTRAINT "Appointment_no_overlap_per_professional";
--   ALTER TABLE "Appointment" DROP CONSTRAINT "Appointment_instants_order_check";
--   CREATE UNIQUE INDEX "Appointment_professionalProfileId_date_startMin_key"
--     ON "Appointment"("professionalProfileId", "date", "startMin");

-- 1. Extensión requerida por el operador de igualdad de GiST sobre `professionalProfileId`.
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- 2. Reporte previo: abortar ante datos que ya violarían la garantía (no se resuelven solos).
DO $$
DECLARE
    invalid_ranges INTEGER;
    overlapping_pairs INTEGER;
    sample TEXT;
BEGIN
    SELECT count(*) INTO invalid_ranges
    FROM "Appointment"
    WHERE "startsAt" IS NOT NULL
      AND "endsAt" IS NOT NULL
      AND "startsAt" >= "endsAt";

    IF invalid_ranges > 0 THEN
        RAISE EXCEPTION
            'Misión 5 abortada: % cita(s) con startsAt >= endsAt. Corrija los instantes antes de aplicar la constraint EXCLUDE.',
            invalid_ranges;
    END IF;

    SELECT count(*) INTO overlapping_pairs
    FROM "Appointment" a
    JOIN "Appointment" b
      ON a."professionalProfileId" = b."professionalProfileId"
     AND a."id" < b."id"
     AND a."status" <> 'CANCELLED'
     AND b."status" <> 'CANCELLED'
     AND a."startsAt" IS NOT NULL AND a."endsAt" IS NOT NULL
     AND b."startsAt" IS NOT NULL AND b."endsAt" IS NOT NULL
     AND tstzrange(a."startsAt", a."endsAt", '[)') && tstzrange(b."startsAt", b."endsAt", '[)');

    IF overlapping_pairs > 0 THEN
        SELECT string_agg(detail, E'\n') INTO sample
        FROM (
            SELECT format(
                     '  profesional %s: cita %s [%s, %s) || cita %s [%s, %s)',
                     a."professionalProfileId", a."id", a."startsAt", a."endsAt",
                     b."id", b."startsAt", b."endsAt"
                   ) AS detail
            FROM "Appointment" a
            JOIN "Appointment" b
              ON a."professionalProfileId" = b."professionalProfileId"
             AND a."id" < b."id"
             AND a."status" <> 'CANCELLED'
             AND b."status" <> 'CANCELLED'
             AND a."startsAt" IS NOT NULL AND a."endsAt" IS NOT NULL
             AND b."startsAt" IS NOT NULL AND b."endsAt" IS NOT NULL
             AND tstzrange(a."startsAt", a."endsAt", '[)') && tstzrange(b."startsAt", b."endsAt", '[)')
            ORDER BY a."professionalProfileId", a."id"
            LIMIT 20
        ) pairs;

        RAISE EXCEPTION E'Misión 5 abortada: % par(es) de citas activas solapadas del mismo profesional. Reprograme o cancele manualmente antes de aplicar la constraint EXCLUDE. Muestra:\n%',
            overlapping_pairs, sample;
    END IF;
END $$;

-- 3. Retirar la unicidad legacy por mismo inicio (D0-5).
DROP INDEX IF EXISTS "Appointment_professionalProfileId_date_startMin_key";

-- 4. Invariante de rango (nullable-safe para filas legacy sin instantes).
ALTER TABLE "Appointment"
    ADD CONSTRAINT "Appointment_instants_order_check"
    CHECK ("startsAt" IS NULL OR "endsAt" IS NULL OR "startsAt" < "endsAt");

-- 5. Garantía de no solapamiento por profesional (semiabierta, solo estados ≠ CANCELLED y con
--    instantes autoritativos; ver la nota del guardián NULL arriba).
ALTER TABLE "Appointment"
    ADD CONSTRAINT "Appointment_no_overlap_per_professional"
    EXCLUDE USING gist (
        "professionalProfileId" WITH =,
        tstzrange("startsAt", "endsAt", '[)') WITH &&
    )
    WHERE ("status" <> 'CANCELLED'
           AND "startsAt" IS NOT NULL
           AND "endsAt" IS NOT NULL);
