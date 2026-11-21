"use strict";
/// ARCHIVO: src/modules/profiles/affiliations/application/use-cases/owner-withdraw-affiliation.use-case.ts
/// Caso de uso: Retiro administrativo de una afiliación ejecutado por el OWNER del consultorio (Owner Withdraw).
Object.defineProperty(exports, "__esModule", { value: true });
exports.OwnerWithdrawAffiliationUseCase = void 0;
const affiliation_errors_1 = require("../../domain/affiliation-errors");
const affiliation_state_machine_1 = require("../../domain/affiliation-state-machine");
class OwnerWithdrawAffiliationUseCase {
    constructor(membershipChecker, unitOfWork) {
        this.membershipChecker = membershipChecker;
        this.unitOfWork = unitOfWork;
    }
    async execute(input) {
        const preMembership = await this.membershipChecker.getActiveMembership(input.actorUserId, input.tenantId);
        if (!preMembership || preMembership.role !== "OWNER") {
            throw new affiliation_errors_1.UnauthorizedAffiliationActionError("WITHDRAW");
        }
        return await this.unitOfWork.execute(async (repos) => {
            // 1. Validar tenant activo
            const isTenantActive = await repos.tenants.isActiveTenant(input.tenantId);
            if (!isTenantActive) {
                throw new affiliation_errors_1.TenantNotActiveError(input.tenantId);
            }
            // 2. Lock de membresía transaccional
            const membership = await repos.memberships.lockActiveMembership(input.actorUserId, input.tenantId);
            if (!membership || membership.role !== "OWNER") {
                throw new affiliation_errors_1.UnauthorizedAffiliationActionError("WITHDRAW");
            }
            // 3. Lock de fila de afiliación
            const locked = await repos.affiliations.lockForRevisionWorkflow(input.tenantId, input.affiliationId);
            if (!locked) {
                throw new affiliation_errors_1.AffiliationNotFoundError(input.affiliationId, input.tenantId);
            }
            // 4. Obtener afiliación actual
            const affiliation = await repos.affiliations.findById(input.tenantId, input.affiliationId);
            if (!affiliation) {
                throw new affiliation_errors_1.AffiliationNotFoundError(input.affiliationId, input.tenantId);
            }
            const latestRevision = await repos.revisions.findLatestByAffiliationId(input.tenantId, input.affiliationId);
            const applicantUserId = latestRevision?.submittedByUserId ?? 0;
            // 5. Validar transición de estado (requiere motivo para OWNER)
            const nextStatus = affiliation_state_machine_1.AffiliationStateMachine.transition(affiliation.status, "WITHDRAW", {
                applicantUserId,
                actor: {
                    authority: "OWNER",
                    userId: input.actorUserId,
                },
                reason: input.reason,
            });
            // 6. Actualizar estado
            const updateResult = await repos.affiliations.updateStatusIfCurrent(input.tenantId, affiliation.id, affiliation.status, nextStatus);
            if (!updateResult.updated) {
                throw new Error("Conflicto concurrente al retirar la afiliación");
            }
            // 7. Registrar evento de auditoría
            await repos.audit.append({
                tenantId: input.tenantId,
                affiliationId: affiliation.id,
                action: "WITHDRAW",
                actorUserId: input.actorUserId,
                previousStatus: affiliation.status,
                nextStatus,
                reason: input.reason,
                occurredAt: new Date(),
            });
            return { affiliation: updateResult.record };
        });
    }
}
exports.OwnerWithdrawAffiliationUseCase = OwnerWithdrawAffiliationUseCase;
