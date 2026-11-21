"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CreateSpecialtyUseCase = void 0;
const catalog_errors_1 = require("../../domain/catalog-errors");
const specialty_dto_1 = require("../dto/specialty.dto");
class CreateSpecialtyUseCase {
    constructor(specialtyRepo) {
        this.specialtyRepo = specialtyRepo;
    }
    async execute(dto, txContext) {
        const trimmedName = dto.name.trim();
        const existing = await this.specialtyRepo.findByName(trimmedName, txContext);
        if (existing && existing.isActive) {
            throw new catalog_errors_1.DuplicateSpecialtyError("La especialidad ya existe");
        }
        if (existing && !existing.isActive) {
            const reactivated = await this.specialtyRepo.update(existing.id, {
                name: trimmedName,
                description: dto.description !== undefined ? dto.description : existing.description,
                isActive: true,
            }, txContext);
            return (0, specialty_dto_1.toSpecialtyResponseDTO)(reactivated);
        }
        const created = await this.specialtyRepo.create({
            name: trimmedName,
            description: dto.description ?? null,
            isActive: true,
        }, txContext);
        return (0, specialty_dto_1.toSpecialtyResponseDTO)(created);
    }
}
exports.CreateSpecialtyUseCase = CreateSpecialtyUseCase;
