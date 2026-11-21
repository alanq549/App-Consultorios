"use strict";
/// ARCHIVO: src/modules/profiles/affiliations/application/use-cases/list-tenant-affiliations.use-case.ts
/// Caso de uso: Listar las afiliaciones de un tenant por parte de un OWNER activo.
Object.defineProperty(exports, "__esModule", { value: true });
exports.ListTenantAffiliationsUseCase = void 0;
const affiliation_errors_1 = require("../../domain/affiliation-errors");
class ListTenantAffiliationsUseCase {
    constructor(membershipChecker, unitOfWork) {
        this.membershipChecker = membershipChecker;
        this.unitOfWork = unitOfWork;
    }
    async execute(input) {
        const membership = await this.membershipChecker.getActiveMembership(input.actorUserId, input.tenantId);
        if (!membership || membership.role !== "OWNER") {
            throw new affiliation_errors_1.UnauthorizedAffiliationActionError("LIST_AFFILIATIONS");
        }
        return await this.unitOfWork.execute(async (repos) => {
            const isTenantActive = await repos.tenants.isActiveTenant(input.tenantId);
            if (!isTenantActive) {
                throw new affiliation_errors_1.TenantNotActiveError(input.tenantId);
            }
            const affiliations = await repos.affiliations.findByTenant(input.tenantId, input.status ? { status: input.status } : undefined);
            const items = [];
            for (const aff of affiliations) {
                const latestRevision = await repos.revisions.findLatestByAffiliationId(input.tenantId, aff.id);
                items.push({
                    affiliation: aff,
                    latestRevision,
                });
            }
            return { items };
        });
    }
}
exports.ListTenantAffiliationsUseCase = ListTenantAffiliationsUseCase;
