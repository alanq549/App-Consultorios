"use strict";
/// ARCHIVO: src/modules/profiles/affiliations/application/use-cases/get-tenant-affiliation.use-case.ts
/// Caso de uso: Consultar el detalle completo de una afiliación por parte del OWNER de un tenant.
Object.defineProperty(exports, "__esModule", { value: true });
exports.GetTenantAffiliationUseCase = void 0;
const affiliation_errors_1 = require("../../domain/affiliation-errors");
class GetTenantAffiliationUseCase {
    constructor(membershipChecker, unitOfWork) {
        this.membershipChecker = membershipChecker;
        this.unitOfWork = unitOfWork;
    }
    async execute(input) {
        const membership = await this.membershipChecker.getActiveMembership(input.actorUserId, input.tenantId);
        if (!membership || membership.role !== "OWNER") {
            throw new affiliation_errors_1.UnauthorizedAffiliationActionError("GET_AFFILIATION");
        }
        return await this.unitOfWork.execute(async (repos) => {
            const isTenantActive = await repos.tenants.isActiveTenant(input.tenantId);
            if (!isTenantActive) {
                throw new affiliation_errors_1.TenantNotActiveError(input.tenantId);
            }
            const affiliation = await repos.affiliations.findById(input.tenantId, input.affiliationId);
            if (!affiliation) {
                throw new affiliation_errors_1.AffiliationNotFoundError(input.affiliationId, input.tenantId);
            }
            const revisions = await repos.revisions.findByAffiliationId(input.tenantId, input.affiliationId);
            const auditTrail = await repos.audit.findByAffiliation(input.tenantId, input.affiliationId);
            return {
                affiliation,
                revisions,
                auditTrail,
            };
        });
    }
}
exports.GetTenantAffiliationUseCase = GetTenantAffiliationUseCase;
