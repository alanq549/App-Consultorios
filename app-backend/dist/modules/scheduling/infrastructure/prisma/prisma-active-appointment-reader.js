"use strict";
/// ARCHIVO: src/modules/scheduling/infrastructure/prisma/prisma-active-appointment-reader.ts
/// Implementación Prisma del puerto `ActiveAppointmentReader` (contexto Scheduling, Fase 6 Misión 3).
///
/// Consulta las citas activas del profesional **por `professionalProfileId`** (agenda global, D0-3),
/// sin particionar por tenant. Solo lee: no muta citas.
///
/// Una fila con **cualquiera** de los dos instantes ausente es heterogénea (P2) y se decide con
/// `tryAppointmentInstants`:
/// - **Completamente datada** (`startsAt` y `endsAt` presentes): futura autoritativa si `endsAt > at`.
/// - Legacy **canónica** (fecha a medianoche UTC, ambos instantes ausentes): puede datarse con el
///   mapping de D0-1, por lo que solo se devuelve si su fin derivado (`date + endMin`) es futuro.
/// - **Irresoluble** (instantes mixtos o fecha no canónica): no puede datarse y se conserva para que
///   la cobertura la trate de forma cerrada (fail-closed).
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaActiveAppointmentReader = void 0;
const prisma_1 = __importDefault(require("../../../../src/shared/database/prisma"));
const prisma_transaction_context_1 = require("../../../../src/shared/database/prisma-transaction-context");
const appointment_datetime_1 = require("@/shared/time/appointment-datetime");
class PrismaActiveAppointmentReader {
    constructor(prisma = prisma_1.default) {
        this.prisma = prisma;
    }
    async listFutureActiveByProfile(profileId, at, tx) {
        const db = (0, prisma_transaction_context_1.extractPrismaClientFromContext)(tx);
        /// Filtro grueso en SQL: fin autoritativo futuro, o **cualquiera** de los dos instantes ausente
        /// (a refinar). No se puede discriminar en SQL entre legacy canónica y fila irresoluble, así que
        /// ambas se traen para decidir con `tryAppointmentInstants` (mitad del contrato fail-closed).
        const candidates = await db.appointment.findMany({
            where: {
                professionalProfileId: profileId,
                status: { in: ["PENDING", "CONFIRMED"] },
                OR: [{ endsAt: { gt: at } }, { endsAt: null }, { startsAt: null }],
            },
            select: {
                id: true,
                date: true,
                startMin: true,
                endMin: true,
                startsAt: true,
                endsAt: true,
                timeZone: true,
            },
        });
        /// Fila completamente datada: el filtro SQL ya garantizó `endsAt > at` (futura autoritativa).
        /// Fila incompleta: legacy canónica solo si su fin derivado (`date + endMin`) es futuro; las
        /// irresolubles (instantes mixtos o fecha no canónica) se conservan para fallar cerrado (P2).
        return candidates.filter((row) => {
            if (row.startsAt != null && row.endsAt != null)
                return true;
            const instants = (0, appointment_datetime_1.tryAppointmentInstants)(row);
            if (!instants)
                return true;
            return instants.endsAt > at;
        });
    }
    /// Proyección de ocupación para disponibilidad (Misión 4): todas las citas no canceladas cuya
    /// fecha civil cae en `[from, to]`. La ventana la aporta el llamador (±1 día) para capturar citas
    /// que cruzan medianoche y solapan por instantes reales (P1). Las filas no datables se devuelven
    /// para que el cálculo falle de forma cerrada (P2).
    async listOccupiedByProfileWindow(profileId, from, to, tx) {
        const db = tx ? (0, prisma_transaction_context_1.extractPrismaClientFromContext)(tx) : this.prisma;
        return db.appointment.findMany({
            where: {
                professionalProfileId: profileId,
                date: { gte: from, lte: to },
                status: { not: "CANCELLED" },
            },
            select: {
                id: true,
                date: true,
                startMin: true,
                endMin: true,
                startsAt: true,
                endsAt: true,
                timeZone: true,
            },
        });
    }
}
exports.PrismaActiveAppointmentReader = PrismaActiveAppointmentReader;
