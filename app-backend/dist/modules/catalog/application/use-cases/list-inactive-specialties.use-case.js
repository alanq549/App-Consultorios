"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ListInactiveSpecialtiesUseCase = void 0;
const specialty_dto_1 = require("../dto/specialty.dto");
class ListInactiveSpecialtiesUseCase {
    constructor(specialtyRepo) {
        this.specialtyRepo = specialtyRepo;
    }
    async execute(txContext) {
        const list = await this.specialtyRepo.listInactive(txContext);
        return list.map(specialty_dto_1.toSpecialtyResponseDTO);
    }
}
exports.ListInactiveSpecialtiesUseCase = ListInactiveSpecialtiesUseCase;
