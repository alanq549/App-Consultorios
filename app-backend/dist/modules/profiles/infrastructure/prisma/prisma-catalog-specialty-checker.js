"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaCatalogSpecialtyChecker = void 0;
/// ARCHIVO: src/modules/profiles/infrastructure/prisma/prisma-catalog-specialty-checker.ts
const prisma_1 = __importDefault(require("../../../../src/shared/database/prisma"));
class PrismaCatalogSpecialtyChecker {
    async countApprovedSpecialties(professionalId, txClient) {
        const db = txClient ?? prisma_1.default;
        return db.professionalSpecialty.count({
            where: {
                professionalId,
                status: "APPROVED",
            },
        });
    }
}
exports.PrismaCatalogSpecialtyChecker = PrismaCatalogSpecialtyChecker;
