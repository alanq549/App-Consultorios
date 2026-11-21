"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.UpdateSpecialtySchema = exports.CreateSpecialtySchema = void 0;
exports.toSpecialtyResponseDTO = toSpecialtyResponseDTO;
/// ARCHIVO: src/modules/catalog/application/dto/specialty.dto.ts
const zod_1 = require("zod");
const specialty_entity_1 = require("../../domain/specialty.entity");
exports.CreateSpecialtySchema = zod_1.z.object({
    name: zod_1.z.string().trim().min(3).max(100),
    description: zod_1.z.string().max(500).optional().nullable(),
});
exports.UpdateSpecialtySchema = zod_1.z.object({
    name: zod_1.z.string().trim().min(3).max(100).optional(),
    description: zod_1.z.string().max(500).optional().nullable(),
    isActive: zod_1.z.boolean().optional(),
});
function toSpecialtyResponseDTO(entity) {
    const snapshot = entity instanceof specialty_entity_1.Specialty ? entity.toSnapshot() : entity;
    return {
        id: snapshot.id,
        name: snapshot.name,
        description: snapshot.description ?? null,
        isActive: snapshot.isActive,
        createdAt: snapshot.createdAt instanceof Date
            ? snapshot.createdAt.toISOString()
            : String(snapshot.createdAt),
        updatedAt: snapshot.updatedAt instanceof Date
            ? snapshot.updatedAt.toISOString()
            : String(snapshot.updatedAt),
    };
}
