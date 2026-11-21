"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.UpdateSpecialtyUseCase = void 0;
const catalog_errors_1 = require("../../domain/catalog-errors");
const specialty_dto_1 = require("../dto/specialty.dto");
class UpdateSpecialtyUseCase {
    constructor(specialtyRepo) {
        this.specialtyRepo = specialtyRepo;
    }
    async execute(id, dto, txContext) {
        const existing = await this.specialtyRepo.findById(id, txContext);
        if (!existing) {
            throw new catalog_errors_1.SpecialtyNotFoundError("Especialidad no encontrada");
        }
        if (dto.name !== undefined) {
            const trimmedName = dto.name.trim();
            if (trimmedName.toLowerCase() !== existing.name.toLowerCase()) {
                const withName = await this.specialtyRepo.findByName(trimmedName, txContext);
                if (withName && withName.id !== id) {
                    throw new catalog_errors_1.DuplicateSpecialtyError("Ya existe una especialidad con ese nombre");
                }
            }
        }
        const updated = await this.specialtyRepo.update(id, {
            name: dto.name?.trim(),
            description: dto.description !== undefined ? dto.description : undefined,
            isActive: dto.isActive !== undefined ? dto.isActive : undefined,
        }, txContext);
        return (0, specialty_dto_1.toSpecialtyResponseDTO)(updated);
    }
}
exports.UpdateSpecialtyUseCase = UpdateSpecialtyUseCase;
