"use strict";
/// ARCHIVO: src/modules/profiles/infrastructure/prisma/prisma-profiles-eligibility-service.ts
/// Implementación de ProfilesEligibilityContract en la infraestructura de Profiles.
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaProfilesEligibilityService = void 0;
const prisma_transaction_context_1 = require("../../../../src/shared/database/prisma-transaction-context");
const suspend_on_specialty_revoked_use_case_1 = require("../../application/use-cases/suspend-on-specialty-revoked.use-case");
const prisma_professional_profile_repository_1 = require("./prisma-professional-profile-repository");
const prisma_catalog_specialty_checker_1 = require("./prisma-catalog-specialty-checker");
class PrismaProfilesEligibilityService {
    constructor(suspendUseCase) {
        if (suspendUseCase) {
            this.suspendUseCase = suspendUseCase;
        }
        else {
            const repo = new prisma_professional_profile_repository_1.PrismaProfessionalProfileRepository();
            const checker = new prisma_catalog_specialty_checker_1.PrismaCatalogSpecialtyChecker();
            this.suspendUseCase = new suspend_on_specialty_revoked_use_case_1.SuspendOnSpecialtyRevokedUseCase(repo, checker);
        }
    }
    async findProfileIdByUserId(userId, txContext) {
        // Lookup opcional: es una lectura simple que sí admite ejecutarse fuera de transacción.
        const db = (0, prisma_transaction_context_1.extractPrismaClientFromContext)(txContext);
        const profile = await db.professionalProfile.findUnique({
            where: { userId },
            select: { id: true },
        });
        return profile ? profile.id : null;
    }
    async lockProfileForUpdate(profileId, txContext) {
        const db = this.requireTransactionalClient(txContext, "lockProfileForUpdate");
        await db.$queryRaw `
      SELECT id FROM "ProfessionalProfile" WHERE id = ${profileId} FOR UPDATE
    `;
    }
    async suspendOnSpecialtyRevoked(profileId, txContext) {
        const db = this.requireTransactionalClient(txContext, "suspendOnSpecialtyRevoked");
        return this.suspendUseCase.execute(profileId, db);
    }
    /**
     * Exige un TransactionContext válido y extrae su cliente transaccional.
     *
     * No permite el fallback al cliente Prisma global: operaciones como el bloqueo
     * `FOR UPDATE` deben ejecutarse dentro de la unidad de trabajo que protege la cuota;
     * degradar silenciosamente a una conexión auto-commit anularía el bloqueo.
     */
    requireTransactionalClient(txContext, operation) {
        if (!txContext) {
            throw new prisma_transaction_context_1.InvalidTransactionContextError(`[Profiles] ${operation} requiere un TransactionContext activo. ` +
                "Se rechazó el fallback al cliente Prisma global para no ejecutar la operación fuera de la transacción prevista.");
        }
        return (0, prisma_transaction_context_1.extractPrismaClientFromContext)(txContext);
    }
}
exports.PrismaProfilesEligibilityService = PrismaProfilesEligibilityService;
