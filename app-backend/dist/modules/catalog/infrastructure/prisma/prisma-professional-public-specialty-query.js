"use strict";
/// ARCHIVO: src/modules/catalog/infrastructure/prisma/prisma-professional-public-specialty-query.ts
/// Implementación fuertemente tipada de la consulta pública de especialidades aprobadas.
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaProfessionalPublicSpecialtyQuery = void 0;
const prisma_transaction_context_1 = require("./prisma-transaction-context");
class PrismaProfessionalPublicSpecialtyQuery {
    async findApprovedSpecialtiesByProfessional(professionalId, txContext) {
        const db = (0, prisma_transaction_context_1.extractPrismaClient)(txContext);
        const records = await db.professionalSpecialty.findMany({
            where: {
                professionalId,
                status: "APPROVED", // Invariante D2: Solo especialidades globalmente APROBADAS
                specialty: {
                    isActive: true, // Invariante D1/D6: Solo especialidades activas
                },
            },
            select: {
                specialtyId: true,
                specialty: {
                    select: {
                        id: true,
                        name: true,
                        description: true,
                    },
                },
            },
            orderBy: {
                specialty: {
                    name: "asc",
                },
            },
        });
        return records;
    }
}
exports.PrismaProfessionalPublicSpecialtyQuery = PrismaProfessionalPublicSpecialtyQuery;
