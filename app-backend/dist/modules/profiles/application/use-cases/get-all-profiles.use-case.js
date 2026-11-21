"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.GetAllProfilesUseCase = void 0;
class GetAllProfilesUseCase {
    constructor(professionalProfileRepo) {
        this.professionalProfileRepo = professionalProfileRepo;
    }
    async execute() {
        return this.professionalProfileRepo.getAllProfiles();
    }
}
exports.GetAllProfilesUseCase = GetAllProfilesUseCase;
