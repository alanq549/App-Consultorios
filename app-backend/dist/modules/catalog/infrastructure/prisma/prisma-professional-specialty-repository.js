"use strict";
/// ARCHIVO: src/modules/catalog/infrastructure/prisma/prisma-professional-specialty-repository.ts
/// Implementación Prisma de ProfessionalSpecialtyRepository para Catalog.
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaProfessionalSpecialtyRepository = void 0;
const professional_specialty_entity_1 = require("../../domain/professional-specialty.entity");
const prisma_transaction_context_1 = require("./prisma-transaction-context");
class PrismaProfessionalSpecialtyRepository {
    toDomain(record) {
        return new professional_specialty_entity_1.ProfessionalSpecialty({
            professionalId: record.professionalId,
            specialtyId: record.specialtyId,
            status: record.status,
            requestedAt: record.requestedAt,
            reviewedAt: record.reviewedAt,
        });
    }
    async findByProfessionalAndSpecialty(professionalId, specialtyId, txContext) {
        const db = (0, prisma_transaction_context_1.extractPrismaClient)(txContext);
        const record = await db.professionalSpecialty.findUnique({
            where: {
                professionalId_specialtyId: {
                    professionalId,
                    specialtyId,
                },
            },
        });
        return record ? this.toDomain(record) : null;
    }
    async countPendingByProfessional(professionalId, txContext) {
        const db = (0, prisma_transaction_context_1.extractPrismaClient)(txContext);
        return db.professionalSpecialty.count({
            where: {
                professionalId,
                status: "PENDING",
            },
        });
    }
    async countApprovedByProfessional(professionalId, txContext) {
        const db = (0, prisma_transaction_context_1.extractPrismaClient)(txContext);
        return db.professionalSpecialty.count({
            where: {
                professionalId,
                status: "APPROVED",
            },
        });
    }
    async save(relation, txContext) {
        const db = (0, prisma_transaction_context_1.extractPrismaClient)(txContext);
        const created = await db.professionalSpecialty.create({
            data: {
                professionalId: relation.professionalId,
                specialtyId: relation.specialtyId,
                status: relation.status,
            },
        });
        return this.toDomain(created);
    }
    async updateStatus(professionalId, specialtyId, status, reviewedAt, txContext) {
        const db = (0, prisma_transaction_context_1.extractPrismaClient)(txContext);
        const updated = await db.professionalSpecialty.update({
            where: {
                professionalId_specialtyId: {
                    professionalId,
                    specialtyId,
                },
            },
            data: {
                status,
                reviewedAt,
            },
        });
        return this.toDomain(updated);
    }
}
exports.PrismaProfessionalSpecialtyRepository = PrismaProfessionalSpecialtyRepository;
