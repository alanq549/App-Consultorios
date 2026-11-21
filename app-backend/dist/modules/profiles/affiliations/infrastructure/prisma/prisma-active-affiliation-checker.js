"use strict";
/// ARCHIVO: src/modules/profiles/affiliations/infrastructure/prisma/prisma-active-affiliation-checker.ts
/// Implementación basada en Prisma del puerto ActiveAffiliationChecker.
///
/// Propósito: resolver, con una única consulta, si un perfil profesional está afiliado de forma
/// activa a un tenant activo. Es el predicado del que dependen las superficies operativas que
/// no almacenan `tenantId` (catálogo de servicios, especialidades del profesional).
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaActiveAffiliationChecker = void 0;
const prisma_1 = __importDefault(require("../../../../../src/shared/database/prisma"));
class PrismaActiveAffiliationChecker {
    /**
     * @param {Pick<PrismaClient, "professionalTenantAffiliation">} [prisma=prismaClient] - Instancia o subconjunto del cliente de Prisma.
     */
    constructor(prisma = prisma_1.default) {
        this.prisma = prisma;
    }
    /**
     * Verifica la afiliación activa del perfil profesional en un tenant activo.
     *
     * @param {number} professionalProfileId - ID del perfil profesional.
     * @param {number} tenantId - ID del tenant seleccionado en la petición.
     * @returns {Promise<boolean>} true si existe la afiliación ACTIVE y el tenant está ACTIVE.
     */
    async hasActiveAffiliation(professionalProfileId, tenantId) {
        const affiliation = await this.prisma.professionalTenantAffiliation.findFirst({
            where: {
                professionalProfileId,
                tenantId,
                status: "ACTIVE",
                tenant: {
                    is: { status: "ACTIVE" },
                },
            },
            select: { id: true },
        });
        return affiliation !== null;
    }
    /**
     * Resuelve el ID de la afiliación ACTIVE del profesional en un tenant activo.
     *
     * @param {number} professionalProfileId - ID del perfil profesional.
     * @param {number} tenantId - ID del tenant seleccionado en la petición.
     * @returns {Promise<number | null>} El `id` de la afiliación ACTIVE, o `null` si no existe.
     */
    async findActiveAffiliationId(professionalProfileId, tenantId) {
        const affiliation = await this.prisma.professionalTenantAffiliation.findFirst({
            where: {
                professionalProfileId,
                tenantId,
                status: "ACTIVE",
                tenant: {
                    is: { status: "ACTIVE" },
                },
            },
            select: { id: true },
        });
        return affiliation?.id ?? null;
    }
}
exports.PrismaActiveAffiliationChecker = PrismaActiveAffiliationChecker;
