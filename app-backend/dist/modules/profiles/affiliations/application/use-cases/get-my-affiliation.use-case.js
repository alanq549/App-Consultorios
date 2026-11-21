"use strict";
/// ARCHIVO: src/modules/profiles/affiliations/application/use-cases/get-my-affiliation.use-case.ts
/// Caso de uso: Consultar las afiliaciones propias del profesional autenticado.
Object.defineProperty(exports, "__esModule", { value: true });
exports.GetMyAffiliationUseCase = void 0;
const affiliation_errors_1 = require("../../domain/affiliation-errors");
class GetMyAffiliationUseCase {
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
            let affiliationRecords = [];
            if (input.tenantId !== undefined) {
                const single = await repos.affiliations.findByProfessionalProfileAndTenant(professionalProfileId, input.tenantId);
                if (single) {
                    affiliationRecords = [single];
                }
            }
            else {
                affiliationRecords =
                    await repos.affiliations.findByProfessionalProfile(professionalProfileId);
            }
            const results = [];
            for (const aff of affiliationRecords) {
                const revisions = await repos.revisions.findByAffiliationId(aff.tenantId, aff.id);
                const latestRevision = await repos.revisions.findLatestByAffiliationId(aff.tenantId, aff.id);
                results.push({
                    affiliation: aff,
                    revisions,
                    latestRevision,
                });
            }
            return { affiliations: results };
        });
    }
}
exports.GetMyAffiliationUseCase = GetMyAffiliationUseCase;
