"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.GetClientProfileUseCase = void 0;
const profile_errors_1 = require("../../domain/profile-errors");
class GetClientProfileUseCase {
    constructor(clientProfileRepo) {
        this.clientProfileRepo = clientProfileRepo;
    }
    async execute(userId) {
        const profile = await this.clientProfileRepo.findByUserId(userId);
        if (!profile) {
            throw new profile_errors_1.ClientProfileNotFoundError("Perfil de cliente no existe");
        }
        return profile;
    }
}
exports.GetClientProfileUseCase = GetClientProfileUseCase;
