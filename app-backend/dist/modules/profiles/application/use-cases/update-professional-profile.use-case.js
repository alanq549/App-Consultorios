"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.UpdateProfessionalProfileUseCase = void 0;
const profile_errors_1 = require("../../domain/profile-errors");
class UpdateProfessionalProfileUseCase {
    constructor(professionalProfileRepo) {
        this.professionalProfileRepo = professionalProfileRepo;
    }
    async execute(userId, input) {
        // Sanitizar explícitamente el input para permitir solo campos editables por el profesional (D2/Fase 4: name, lastName, phone)
        const sanitizedInput = {};
        if (input.name !== undefined)
            sanitizedInput.name = input.name;
        if (input.lastName !== undefined)
            sanitizedInput.lastName = input.lastName;
        if (input.phone !== undefined)
            sanitizedInput.phone = input.phone;
        const hasValidField = Object.values(sanitizedInput).some((v) => v !== undefined && v !== null);
        if (!hasValidField) {
            throw new profile_errors_1.InvalidProfileDataError("No hay campos para actualizar");
        }
        const existing = await this.professionalProfileRepo.findByUserId(userId);
        if (!existing) {
            throw new profile_errors_1.ProfessionalProfileNotFoundError("Perfil profesional no existe");
        }
        return this.professionalProfileRepo.updateByUserId(userId, sanitizedInput);
    }
}
exports.UpdateProfessionalProfileUseCase = UpdateProfessionalProfileUseCase;
