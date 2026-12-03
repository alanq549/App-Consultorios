"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaGuestRetentionRegistrar = void 0;
const prisma_transaction_context_1 = require("../../../../src/shared/database/prisma-transaction-context");
const guest_retention_calculator_1 = require("@/shared/retention/guest-retention-calculator");
/**
 * Implementación Prisma del puerto `GuestRetentionRegistrarPort`.
 *
 * Registra la elegibilidad de anonimización de un `GuestClient` en la tabla
 * `GuestRetention` usando la misma transacción en que se crea la cita pagada,
 * utilizando `calculateGuestEligibility` desde `@/shared/retention`.
 *
 * Invariante P2 — Atomicidad ante concurrencia:
 * Utiliza una instrucción PostgreSQL atómica `INSERT ... ON CONFLICT ("guestId") DO UPDATE`
 * con la función `GREATEST(...)`. Esto garantiza que múltiples registros concurrentes
 * para el mismo `guestId` nunca generen errores de colisión única (P2002) ni sobrescriban
 * una fecha mayor con una fecha menor, garantizando la serialización atómica en base de datos.
 */
class PrismaGuestRetentionRegistrar {
    async registerEligibility(guestId, endsAt, tx) {
        const db = (0, prisma_transaction_context_1.extractPrismaClientFromContext)(tx);
        const calculatedEligibleAt = (0, guest_retention_calculator_1.calculateGuestEligibility)(endsAt);
        // Operación atómica en PostgreSQL con preservación del máximo bajo bloqueo de fila (ON CONFLICT)
        if (typeof db.$executeRaw === "function") {
            await db.$executeRaw `
        INSERT INTO "GuestRetention" ("guestId", "eligibleAt", "status", "updatedAt")
        VALUES (${guestId}, ${calculatedEligibleAt}, 'PENDING'::"GuestRetentionStatus", clock_timestamp())
        ON CONFLICT ("guestId")
        DO UPDATE SET
          "eligibleAt" = CASE
            WHEN "GuestRetention"."eligibleAt" IS NULL THEN EXCLUDED."eligibleAt"
            WHEN EXCLUDED."eligibleAt" IS NULL THEN "GuestRetention"."eligibleAt"
            ELSE GREATEST("GuestRetention"."eligibleAt", EXCLUDED."eligibleAt")
          END,
          "updatedAt" = clock_timestamp()
      `;
            return;
        }
        // Fallback para entornos de pruebas con mocks Prisma en memoria sin $executeRaw
        const existing = await db.guestRetention.findUnique({
            where: { guestId },
            select: { eligibleAt: true },
        });
        if (!existing) {
            await db.guestRetention.create({
                data: {
                    guestId,
                    eligibleAt: calculatedEligibleAt,
                    status: "PENDING",
                },
            });
        }
        else {
            const shouldUpdate = !existing.eligibleAt || calculatedEligibleAt.getTime() > existing.eligibleAt.getTime();
            if (shouldUpdate) {
                await db.guestRetention.update({
                    where: { guestId },
                    data: {
                        eligibleAt: calculatedEligibleAt,
                    },
                });
            }
        }
    }
}
exports.PrismaGuestRetentionRegistrar = PrismaGuestRetentionRegistrar;
