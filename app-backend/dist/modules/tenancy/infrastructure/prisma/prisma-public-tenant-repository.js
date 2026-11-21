"use strict";
/// ARCHIVO: src/modules/tenancy/infrastructure/prisma/prisma-public-tenant-repository.ts
/// Implementación basada en Prisma del puerto PublicTenantRepository.
///
/// Propósito: Consultar en la base de datos la información pública de un tenant
/// mediante el ORM Prisma, filtrando estrictamente que su estado se encuentre activo.
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaPublicTenantRepository = void 0;
const prisma_1 = __importDefault(require("../../../../src/shared/database/prisma"));
/**
 * Repositorio de infraestructura que realiza consultas de lectura pública
 * sobre la entidad Tenant utilizando Prisma Client.
 */
class PrismaPublicTenantRepository {
    /// Busca un tenant activo en la base de datos por su identificador único (`id`).
    /// Retorna un objeto con el `id` si existe y está activo (`status: "ACTIVE"`), o `null` en caso contrario.
    async findActiveTenantById(tenantId) {
        // Consulta directa a la tabla tenant aplicando filtro por ID y estado activo.
        const tenant = await prisma_1.default.tenant.findFirst({
            where: {
                id: tenantId,
                status: "ACTIVE",
            },
            select: {
                id: true,
            },
        });
        return tenant;
    }
}
exports.PrismaPublicTenantRepository = PrismaPublicTenantRepository;
