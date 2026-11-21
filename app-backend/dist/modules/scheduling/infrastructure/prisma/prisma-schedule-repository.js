"use strict";
/// ARCHIVO: src/modules/scheduling/infrastructure/prisma/prisma-schedule-repository.ts
/// Implementación Prisma del puerto `ScheduleRepository` (contexto Scheduling, Fase 6 Misión 3).
///
/// Todas las operaciones usan el cliente del `TransactionContext` recibido: el CRUD de horarios se
/// ejecuta bajo el lock de perfil que abren los casos de uso. La tabla `Schedule` es tenant-neutral
/// (D0-3): nunca se filtra por `tenantId`.
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaScheduleRepository = void 0;
const prisma_transaction_context_1 = require("../../../../src/shared/database/prisma-transaction-context");
class PrismaScheduleRepository {
    db(tx) {
        return (0, prisma_transaction_context_1.extractPrismaClientFromContext)(tx);
    }
    async listActiveByProfile(profileId, tx) {
        return this.db(tx).schedule.findMany({
            where: { profileId, isActive: true },
            orderBy: [{ dayOfWeek: "asc" }, { startMin: "asc" }],
        });
    }
    async findOwnedById(id, profileId, tx) {
        return this.db(tx).schedule.findFirst({ where: { id, profileId } });
    }
    async create(profileId, data, tx) {
        return this.db(tx).schedule.create({
            data: {
                profileId,
                dayOfWeek: data.dayOfWeek,
                startMin: data.startMin,
                endMin: data.endMin,
            },
        });
    }
    async update(id, data, tx) {
        return this.db(tx).schedule.update({ where: { id }, data });
    }
    async deactivate(id, tx) {
        return this.db(tx).schedule.update({
            where: { id },
            data: { isActive: false },
        });
    }
}
exports.PrismaScheduleRepository = PrismaScheduleRepository;
