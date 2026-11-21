"use strict";
/// ARCHIVO: src/modules/scheduling/infrastructure/prisma/prisma-schedule-reader.ts
/// Implementación Prisma del puerto `ScheduleReader`.
///
/// La lectura filtra por `profileId` (agenda global por perfil) y por `isActive`; no conoce
/// `tenantId` porque la tabla `Schedule` es tenant-neutral (D0-3). La visibilidad por tenant se
/// resuelve en el caso de uso, no aquí.
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaScheduleReader = void 0;
const prisma_1 = __importDefault(require("../../../../src/shared/database/prisma"));
const prisma_transaction_context_1 = require("../../../../src/shared/database/prisma-transaction-context");
class PrismaScheduleReader {
    constructor(prisma = prisma_1.default) {
        this.prisma = prisma;
    }
    async listActiveBlocks(profileId, tx) {
        const db = tx ? (0, prisma_transaction_context_1.extractPrismaClientFromContext)(tx) : this.prisma;
        return db.schedule.findMany({
            where: { profileId, isActive: true },
            orderBy: { dayOfWeek: "asc" },
        });
    }
}
exports.PrismaScheduleReader = PrismaScheduleReader;
