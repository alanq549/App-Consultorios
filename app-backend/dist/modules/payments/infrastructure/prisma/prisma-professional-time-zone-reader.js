"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaProfessionalTimeZoneReader = void 0;
const prisma_transaction_context_1 = require("../../../../src/shared/database/prisma-transaction-context");
const prisma_1 = __importDefault(require("../../../../src/shared/database/prisma"));
class PrismaProfessionalTimeZoneReader {
    async getTimeZone(professionalProfileId, tx) {
        const db = tx ? (0, prisma_transaction_context_1.extractPrismaClientFromContext)(tx) : prisma_1.default;
        const profile = await db.professionalProfile.findUnique({
            where: { id: professionalProfileId },
            select: { timeZone: true },
        });
        return profile?.timeZone ?? "America/Mexico_City";
    }
    async getProfessionalSnapshot(professionalProfileId, tx) {
        const db = tx ? (0, prisma_transaction_context_1.extractPrismaClientFromContext)(tx) : prisma_1.default;
        const profile = await db.professionalProfile.findUnique({
            where: { id: professionalProfileId },
            select: { timeZone: true, name: true, lastName: true },
        });
        if (!profile)
            return null;
        return {
            timeZone: profile.timeZone ?? "America/Mexico_City",
            name: profile.name,
            lastName: profile.lastName,
        };
    }
}
exports.PrismaProfessionalTimeZoneReader = PrismaProfessionalTimeZoneReader;
