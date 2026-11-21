"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ListProfessionalPublicSpecialtiesUseCase = void 0;
const public_catalog_dto_1 = require("../dto/public-catalog.dto");
class ListProfessionalPublicSpecialtiesUseCase {
    constructor(affiliationChecker, queryPort) {
        this.affiliationChecker = affiliationChecker;
        this.queryPort = queryPort;
    }
    async execute(params, txContext) {
        const isAffiliated = await this.affiliationChecker.hasActiveAffiliation(params.profileId, params.tenantId);
        // Si el profesional no mantiene una afiliación activa en el tenant, devuelve null (responderá 404)
        if (!isAffiliated) {
            return null;
        }
        const records = await this.queryPort.findApprovedSpecialtiesByProfessional(params.profileId, txContext);
        // Proyección pública explícita: garantiza que NUNCA se expongan estados de elegibilidad (PENDING/REJECTED)
        return records.map(public_catalog_dto_1.toProfessionalPublicSpecialtyDTO);
    }
}
exports.ListProfessionalPublicSpecialtiesUseCase = ListProfessionalPublicSpecialtiesUseCase;
