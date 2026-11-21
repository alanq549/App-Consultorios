"use strict";
/// ARCHIVO: src/modules/catalog/infrastructure/prisma/prisma-specialty-repository.ts
/// Implementación de SpecialtyRepository desacoplada en puertos y enlazada con Prisma.
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaSpecialtyRepository = void 0;
const specialty_entity_1 = require("../../domain/specialty.entity");
const prisma_transaction_context_1 = require("./prisma-transaction-context");
class PrismaSpecialtyRepository {
    toDomain(record) {
        return specialty_entity_1.Specialty.create({
            id: record.id,
            name: record.name,
            description: record.description,
            isActive: record.isActive,
            createdAt: record.createdAt,
            updatedAt: record.updatedAt,
        });
    }
    async findById(id, txContext) {
        const db = (0, prisma_transaction_context_1.extractPrismaClient)(txContext);
        const record = await db.specialty.findUnique({
            where: { id },
        });
        return record ? this.toDomain(record) : null;
    }
    async findByName(name, txContext) {
        const db = (0, prisma_transaction_context_1.extractPrismaClient)(txContext);
        const record = await db.specialty.findUnique({
            where: { name },
        });
        return record ? this.toDomain(record) : null;
    }
    async listActive(txContext) {
        const db = (0, prisma_transaction_context_1.extractPrismaClient)(txContext);
        const records = await db.specialty.findMany({
            where: { isActive: true },
            orderBy: { name: "asc" },
        });
        return records.map((record) => this.toDomain(record));
    }
    async listInactive(txContext) {
        const db = (0, prisma_transaction_context_1.extractPrismaClient)(txContext);
        const records = await db.specialty.findMany({
            where: { isActive: false },
            orderBy: { name: "asc" },
        });
        return records.map((record) => this.toDomain(record));
    }
    async create(data, txContext) {
        const db = (0, prisma_transaction_context_1.extractPrismaClient)(txContext);
        const record = await db.specialty.create({
            data: {
                name: data.name,
                description: data.description ?? null,
                isActive: data.isActive ?? true,
            },
        });
        return this.toDomain(record);
    }
    async update(id, data, txContext) {
        const db = (0, prisma_transaction_context_1.extractPrismaClient)(txContext);
        const record = await db.specialty.update({
            where: { id },
            data: {
                ...(data.name !== undefined ? { name: data.name } : {}),
                ...(data.description !== undefined
                    ? { description: data.description }
                    : {}),
                ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
            },
        });
        return this.toDomain(record);
    }
}
exports.PrismaSpecialtyRepository = PrismaSpecialtyRepository;
