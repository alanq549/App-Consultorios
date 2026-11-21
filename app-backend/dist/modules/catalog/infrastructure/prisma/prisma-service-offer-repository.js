"use strict";
/// ARCHIVO: src/modules/catalog/infrastructure/prisma/prisma-service-offer-repository.ts
/// Implementación Prisma del repositorio de ofertas reservables (D3).
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaServiceOfferRepository = void 0;
const service_offer_entity_1 = require("../../domain/offer/service-offer.entity");
const prisma_transaction_context_1 = require("./prisma-transaction-context");
const service_row_lock_1 = require("@/shared/database/service-row-lock");
class PrismaServiceOfferRepository {
    toDomain(record) {
        return service_offer_entity_1.ServiceOffer.fromPersistence({
            id: record.id,
            name: record.name,
            description: record.description,
            durationMin: record.durationMin,
            price: record.price.toString(),
            isActive: record.isActive,
            profileId: record.profileId,
            affiliationId: record.affiliationId ?? null,
            specialtyId: record.specialtyId,
            specialty: record.specialty
                ? { id: record.specialty.id, name: record.specialty.name }
                : null,
            createdAt: record.createdAt,
            updatedAt: record.updatedAt,
        });
    }
    async findById(id, txContext) {
        const db = (0, prisma_transaction_context_1.extractPrismaClient)(txContext);
        const record = await db.service.findUnique({
            where: { id },
            include: { specialty: true },
        });
        return record ? this.toDomain(record) : null;
    }
    async findByNameInAffiliation(affiliationId, name, excludeId, txContext) {
        const db = (0, prisma_transaction_context_1.extractPrismaClient)(txContext);
        const record = await db.service.findFirst({
            where: {
                affiliationId,
                name,
                ...(excludeId !== undefined ? { NOT: { id: excludeId } } : {}),
            },
            include: { specialty: true },
        });
        return record ? this.toDomain(record) : null;
    }
    async listActiveByAffiliation(affiliationId, txContext) {
        const db = (0, prisma_transaction_context_1.extractPrismaClient)(txContext);
        const records = await db.service.findMany({
            where: { affiliationId, isActive: true },
            orderBy: { createdAt: "asc" },
            include: { specialty: true },
        });
        return records.map((record) => this.toDomain(record));
    }
    async create(data, txContext) {
        const db = (0, prisma_transaction_context_1.extractPrismaClient)(txContext);
        const record = await db.service.create({
            data: {
                name: data.name,
                description: data.description,
                durationMin: data.durationMin,
                price: data.price,
                profileId: data.profileId,
                affiliationId: data.affiliationId,
                specialtyId: data.specialtyId,
            },
            include: { specialty: true },
        });
        return this.toDomain(record);
    }
    async update(id, data, txContext) {
        const db = (0, prisma_transaction_context_1.extractPrismaClient)(txContext);
        const record = await db.service.update({
            where: { id },
            data: {
                ...(data.name !== undefined ? { name: data.name } : {}),
                ...(data.description !== undefined
                    ? { description: data.description }
                    : {}),
                ...(data.durationMin !== undefined
                    ? { durationMin: data.durationMin }
                    : {}),
                ...(data.price !== undefined ? { price: data.price } : {}),
                ...(data.specialtyId !== undefined
                    ? { specialtyId: data.specialtyId }
                    : {}),
            },
            include: { specialty: true },
        });
        return this.toDomain(record);
    }
    async deactivate(id, txContext) {
        const db = (0, prisma_transaction_context_1.extractPrismaClient)(txContext);
        const record = await db.service.update({
            where: { id },
            data: { isActive: false },
            include: { specialty: true },
        });
        return this.toDomain(record);
    }
    async lockForUpdate(id, txContext) {
        await (0, service_row_lock_1.lockServiceRowForUpdate)(id, txContext);
    }
}
exports.PrismaServiceOfferRepository = PrismaServiceOfferRepository;
