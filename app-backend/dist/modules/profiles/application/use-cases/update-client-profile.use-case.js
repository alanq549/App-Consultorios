"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.UpdateClientProfileUseCase = void 0;
const profile_errors_1 = require("../../domain/profile-errors");
class UpdateClientProfileUseCase {
    constructor(clientProfileRepo) {
        this.clientProfileRepo = clientProfileRepo;
    }
    async execute(userId, input) {
        const hasValidField = Object.values(input).some((v) => v !== undefined && v !== null);
        if (!hasValidField) {
            throw new profile_errors_1.InvalidProfileDataError("No hay campos para actualizar");
        }
        const existing = await this.clientProfileRepo.findByUserId(userId);
        if (!existing) {
            throw new profile_errors_1.ClientProfileNotFoundError("Perfil de cliente no existe");
        }
        return this.clientProfileRepo.updateByUserId(userId, input);
    }
}
exports.UpdateClientProfileUseCase = UpdateClientProfileUseCase;
