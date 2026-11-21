"use strict";
/// ARCHIVO: src/modules/profiles/affiliations/application/use-cases/withdraw-affiliation.use-case.ts
/// Caso de uso: Retiro voluntario del profesional de una afiliación (Withdraw).
Object.defineProperty(exports, "__esModule", { value: true });
exports.WithdrawAffiliationUseCase = void 0;
const affiliation_errors_1 = require("../../domain/affiliation-errors");
const affiliation_state_machine_1 = require("../../domain/affiliation-state-machine");
class WithdrawAffiliationUseCase {
    constructor(profileOwnerChecker, unitOfWork) {
        this.profileOwnerChecker = profileOwnerChecker;
        this.unitOfWork = unitOfWork;
    }
    async execute(input) {
        const professionalProfileId = await this.profileOwnerChecker.getProfileIdByUserId(input.actorUserId);
        if (!professionalProfileId) {
            throw new affiliation_errors_1.ProfessionalProfileNotFoundError(input.actorUserId);
        }
        return await this.unitOfWork.execute(async (repos) => {
            // 1. Validar que el tenant esté activo
            const isTenantActive = await repos.tenants.isActiveTenant(input.tenantId);
            if (!isTenantActive) {
                throw new affiliation_errors_1.TenantNotActiveError(input.tenantId);
            }
            // 2. Bloqueo de fila
            const locked = await repos.affiliations.lockForRevisionWorkflow(input.tenantId, input.affiliationId);
            if (!locked) {
                throw new affiliation_errors_1.AffiliationNotFoundError(input.affiliationId, input.tenantId);
            }
            // 3. Obtener afiliación y comprobar titularidad
            const affiliation = await repos.affiliations.findById(input.tenantId, input.affiliationId);
            if (!affiliation) {
                throw new affiliation_errors_1.AffiliationNotFoundError(input.affiliationId, input.tenantId);
            }
            if (affiliation.professionalProfileId !== professionalProfileId) {
                throw new affiliation_errors_1.UnauthorizedAffiliationActionError("WITHDRAW");
            }
            // 4. Validar transición con la máquina de estados
            const nextStatus = affiliation_state_machine_1.AffiliationStateMachine.transition(affiliation.status, "WITHDRAW", {
                actor: {
                    authority: "SELF",
                    userId: input.actorUserId,
                },
                applicantUserId: input.actorUserId,
                reason: input.reason,
            });
            // 5. Actualizar estado
            const updateResult = await repos.affiliations.updateStatusIfCurrent(input.tenantId, affiliation.id, affiliation.status, nextStatus);
            if (!updateResult.updated) {
                throw new Error("Conflicto concurrente al actualizar estado de la afiliación");
            }
            // 6. Registrar evento de auditoría
            await repos.audit.append({
                tenantId: input.tenantId,
                affiliationId: affiliation.id,
                action: "WITHDRAW",
                actorUserId: input.actorUserId,
                previousStatus: affiliation.status,
                nextStatus,
                reason: input.reason ?? null,
                occurredAt: new Date(),
            });
            return { affiliation: updateResult.record };
        });
    }
}
exports.WithdrawAffiliationUseCase = WithdrawAffiliationUseCase;
