"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.GetPublicProfessionalProfileUseCase = void 0;
class GetPublicProfessionalProfileUseCase {
    constructor(professionalProfileRepo) {
        this.professionalProfileRepo = professionalProfileRepo;
    }
    async execute(profileId, tenantId) {
        return this.professionalProfileRepo.getPublicById(profileId, tenantId);
    }
}
exports.GetPublicProfessionalProfileUseCase = GetPublicProfessionalProfileUseCase;
