"use strict";
/// ARCHIVO: src/modules/scheduling/infrastructure/prisma/prisma-professional-profile-locator.ts
/// Implementación Prisma del puerto `ProfessionalProfileLocator` (contexto Scheduling, Misión 3).
///
/// Resuelve el perfil del titular autenticado por `userId`. Es una lectura simple que participa del
/// `TransactionContext` activo para que el lock posterior se tome sobre el mismo snapshot.
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaProfessionalProfileLocator = void 0;
const prisma_transaction_context_1 = require("../../../../src/shared/database/prisma-transaction-context");
class PrismaProfessionalProfileLocator {
    async findProfileIdByUserId(userId, tx) {
        const db = (0, prisma_transaction_context_1.extractPrismaClientFromContext)(tx);
        const profile = await db.professionalProfile.findUnique({
            where: { userId },
            select: { id: true },
        });
        return profile ? profile.id : null;
    }
}
exports.PrismaProfessionalProfileLocator = PrismaProfessionalProfileLocator;
