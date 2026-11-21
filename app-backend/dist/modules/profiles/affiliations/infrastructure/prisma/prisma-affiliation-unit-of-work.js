"use strict";
/// ARCHIVO: src/modules/profiles/affiliations/infrastructure/prisma/prisma-affiliation-unit-of-work.ts
/// Implementación basada en Prisma del puerto AffiliationUnitOfWork.
///
/// Propósito: Adaptador de infraestructura que gestiona transacciones interactivas de Prisma (`prisma.$transaction`).
/// Instancia repositorios scoping su cliente al objeto de transacción `tx` (Prisma.TransactionClient) 
/// para garantizar que todas las operaciones dentro del callback se ejecuten bajo el mismo límite atómico ACID.
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaAffiliationUnitOfWork = void 0;
const prisma_affiliation_repository_1 = require("./prisma-affiliation-repository");
const prisma_affiliation_revision_repository_1 = require("./prisma-affiliation-revision-repository");
const prisma_affiliation_audit_repository_1 = require("./prisma-affiliation-audit-repository");
const prisma_affiliation_audit_hold_repository_1 = require("./prisma-affiliation-audit-hold-repository");
const prisma_active_membership_checker_1 = require("./prisma-active-membership-checker");
const prisma_active_tenant_checker_1 = require("./prisma-active-tenant-checker");
const prisma_1 = __importDefault(require("../../../../../src/shared/database/prisma"));
/**
 * Adaptador de infraestructura que implementa el Unit of Work
 * utilizando transacciones interactivas de Prisma.
 */
class PrismaAffiliationUnitOfWork {
    /// Ejecuta un callback de trabajo dentro de un bloque transaccional interactivo de Prisma.
    ///
    /// Instancia repositorios de infraestructura concretos inyectándoles el cliente `tx`.
    /// Si el callback `work` resuelve exitosamente, Prisma realiza un `commit` automático.
    /// Si ocurre un error o excepción dentro del callback, Prisma revierte (`rollback`)
    /// automáticamente todos los cambios realizados por los repositorios.
    ///
    /// @template T - Tipo de dato retornado por el callback de trabajo.
    /// @param work - Callback asíncrono que recibe los repositorios transaccionales.
    /// @returns Resultado del callback `work` tras confirmar la transacción.
    async execute(work) {
        // Inicia una transacción interactiva en la base de datos a través de Prisma.
        return prisma_1.default.$transaction(async (tx) => {
            // Se crean los repositorios inyectando el cliente transaccional 'tx'
            // en lugar del cliente global de Prisma.
            const repositories = {
                affiliations: new prisma_affiliation_repository_1.PrismaAffiliationRepository(tx),
                revisions: new prisma_affiliation_revision_repository_1.PrismaAffiliationRevisionRepository(tx),
                audit: new prisma_affiliation_audit_repository_1.PrismaAffiliationAuditRepository(tx),
                auditHolds: new prisma_affiliation_audit_hold_repository_1.PrismaAffiliationAuditHoldRepository(tx),
                memberships: new prisma_active_membership_checker_1.PrismaActiveMembershipChecker(tx),
                tenants: new prisma_active_tenant_checker_1.PrismaActiveTenantChecker(tx),
            };
            // Ejecuta la lógica del caso de uso pasando el conjunto de repositorios aislados.
            return work(repositories);
        });
    }
}
exports.PrismaAffiliationUnitOfWork = PrismaAffiliationUnitOfWork;
