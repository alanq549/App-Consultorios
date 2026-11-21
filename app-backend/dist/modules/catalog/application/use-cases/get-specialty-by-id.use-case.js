"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.GetSpecialtyByIdUseCase = void 0;
const catalog_errors_1 = require("../../domain/catalog-errors");
const specialty_dto_1 = require("../dto/specialty.dto");
class GetSpecialtyByIdUseCase {
    constructor(specialtyRepo) {
        this.specialtyRepo = specialtyRepo;
    }
    async execute(id, txContext) {
        const specialty = await this.specialtyRepo.findById(id, txContext);
        if (!specialty) {
            throw new catalog_errors_1.SpecialtyNotFoundError("Especialidad no encontrada");
        }
        return (0, specialty_dto_1.toSpecialtyResponseDTO)(specialty);
    }
}
exports.GetSpecialtyByIdUseCase = GetSpecialtyByIdUseCase;
