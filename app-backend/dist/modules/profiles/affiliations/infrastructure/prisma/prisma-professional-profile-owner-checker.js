"use strict";
/// ARCHIVO: src/modules/profiles/affiliations/infrastructure/prisma/prisma-professional-profile-owner-checker.ts
/// Implementación basada en Prisma del puerto ProfessionalProfileOwnerChecker.
///
/// Propósito: Consultar de manera eficiente la existencia y el ID del perfil profesional
/// perteneciente a un usuario autenticado a partir de su `userId`.
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaProfessionalProfileOwnerChecker = void 0;
const prisma_1 = __importDefault(require("../../../../../src/shared/database/prisma"));
class PrismaProfessionalProfileOwnerChecker {
    constructor(prisma = prisma_1.default) {
        this.prisma = prisma;
    }
    /**
     * Obtiene el ID del perfil profesional perteneciente al usuario autenticado.
     * Retorna null si el usuario no tiene perfil profesional registrado.
     *
     * @param userId - ID del usuario autenticado.
     * @returns ID del perfil profesional o null si no existe.
     */
    async getProfileIdByUserId(userId) {
        const profile = await this.prisma.professionalProfile.findUnique({
            where: { userId },
            select: { id: true },
        });
        return profile?.id ?? null;
    }
}
exports.PrismaProfessionalProfileOwnerChecker = PrismaProfessionalProfileOwnerChecker;
