"use strict";
/// ARCHIVO: src/modules/tenancy/infrastructure/prisma/prisma-tenant-context-repository.ts
/// Implementación basada en Prisma del puerto TenantContextRepository.
///
/// Propósito: Consultar en la base de datos la relación entre un usuario y un tenant
/// mediante el ORM Prisma, transformando la estructura de datos interna
/// al tipo del dominio (TenantContextRecord).
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaTenantContextRepository = void 0;
const prisma_1 = __importDefault(require("../../../../src/shared/database/prisma"));
/**
 * Repositorio de infraestructura que interactúa directamente con la base de datos
 * a través del cliente global de Prisma.
 */
class PrismaTenantContextRepository {
    /// Consulta la membresía del usuario en un tenant utilizando la clave compuesta (userId_tenantId).
    /// Retorna la estructura TenantContextRecord mapeada o `null` si no existe la relación.
    async findMembershipContext(userId, tenantId) {
        // Consulta optimizada utilizando campos seleccionados (select) para evitar sobrecarga de datos.
        const membership = await prisma_1.default.tenantMembership.findUnique({
            where: {
                userId_tenantId: {
                    userId,
                    tenantId,
                },
            },
            select: {
                role: true,
                status: true,
                joinedAt: true,
                tenant: {
                    select: {
                        id: true,
                        name: true,
                        slug: true,
                        status: true,
                    },
                },
            },
        });
        // Si no se encuentra la membresía, se retorna null cumpliendo el contrato de la interfaz.
        if (!membership) {
            return null;
        }
        // Mapeo del resultado de la base de datos hacia el contrato del dominio (TenantContextRecord).
        return {
            tenant: {
                id: membership.tenant.id,
                name: membership.tenant.name,
                slug: membership.tenant.slug,
                status: membership.tenant.status,
            },
            membership: {
                role: membership.role,
                status: membership.status,
                joinedAt: membership.joinedAt,
            },
        };
    }
}
exports.PrismaTenantContextRepository = PrismaTenantContextRepository;
