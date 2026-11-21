"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ListPublicProfessionalProfilesUseCase = void 0;
class ListPublicProfessionalProfilesUseCase {
    constructor(professionalProfileRepo) {
        this.professionalProfileRepo = professionalProfileRepo;
    }
    async execute(tenantId) {
        return this.professionalProfileRepo.getAllPublic(tenantId);
    }
}
exports.ListPublicProfessionalProfilesUseCase = ListPublicProfessionalProfilesUseCase;
