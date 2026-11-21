"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.GetPendingProfilesUseCase = void 0;
class GetPendingProfilesUseCase {
    constructor(professionalProfileRepo) {
        this.professionalProfileRepo = professionalProfileRepo;
    }
    async execute() {
        return this.professionalProfileRepo.getPendingProfiles();
    }
}
exports.GetPendingProfilesUseCase = GetPendingProfilesUseCase;
