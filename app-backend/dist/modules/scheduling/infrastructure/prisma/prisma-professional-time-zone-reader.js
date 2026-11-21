"use strict";
/// ARCHIVO: src/modules/scheduling/infrastructure/prisma/prisma-professional-time-zone-reader.ts
/// Implementación Prisma del puerto `ProfessionalTimeZoneReader` (contexto Scheduling, Misión 4).
///
/// Lectura simple y tenant-neutral: la zona pertenece al perfil profesional (agenda global, D0-3).
/// No se usa la zona del proceso ni del tenant, y `null` se propaga tal cual (nunca como UTC).
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaProfessionalTimeZoneReader = void 0;
const prisma_1 = __importDefault(require("../../../../src/shared/database/prisma"));
class PrismaProfessionalTimeZoneReader {
    constructor(prisma = prisma_1.default) {
        this.prisma = prisma;
    }
    async findTimeZone(profileId) {
        const profile = await this.prisma.professionalProfile.findUnique({
            where: { id: profileId },
            select: { timeZone: true },
        });
        return profile?.timeZone ?? null;
    }
}
exports.PrismaProfessionalTimeZoneReader = PrismaProfessionalTimeZoneReader;
