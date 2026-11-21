"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ListActiveSpecialtiesUseCase = void 0;
const public_catalog_dto_1 = require("../dto/public-catalog.dto");
class ListActiveSpecialtiesUseCase {
    constructor(specialtyRepo) {
        this.specialtyRepo = specialtyRepo;
    }
    async execute(txContext) {
        const list = await this.specialtyRepo.listActive(txContext);
        return list.map(public_catalog_dto_1.toPublicSpecialtyDTO);
    }
}
exports.ListActiveSpecialtiesUseCase = ListActiveSpecialtiesUseCase;
