-- AddUniqueConstraint: BookingHold(tenantId, idempotencyKey)
-- Permite idempotencia garantizada a nivel de base de datos por tenant.
-- Solo aplica filas donde idempotencyKey IS NOT NULL (índice parcial implícito
-- en Postgres para columnas nullable en UNIQUE).

CREATE UNIQUE INDEX IF NOT EXISTS "BookingHold_tenantId_idempotencyKey_key"
  ON "BookingHold"("tenantId", "idempotencyKey")
  WHERE "idempotencyKey" IS NOT NULL;
