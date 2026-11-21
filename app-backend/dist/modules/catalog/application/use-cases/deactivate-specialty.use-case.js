"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DeactivateSpecialtyUseCase = void 0;
const catalog_errors_1 = require("../../domain/catalog-errors");
const specialty_dto_1 = require("../dto/specialty.dto");
class DeactivateSpecialtyUseCase {
    constructor(specialtyRepo) {
        this.specialtyRepo = specialtyRepo;
    }
    async execute(id, txContext) {
        const existing = await this.specialtyRepo.findById(id, txContext);
        if (!existing) {
            throw new catalog_errors_1.SpecialtyNotFoundError("Especialidad no encontrada");
        }
        const deactivated = await this.specialtyRepo.update(id, { isActive: false }, txContext);
        return (0, specialty_dto_1.toSpecialtyResponseDTO)(deactivated);
    }
}
exports.DeactivateSpecialtyUseCase = DeactivateSpecialtyUseCase;
