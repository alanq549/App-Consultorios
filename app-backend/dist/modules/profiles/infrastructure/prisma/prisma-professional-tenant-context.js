"use strict";
/// ARCHIVO: src/modules/profiles/infrastructure/prisma/prisma-professional-tenant-context.ts
/// Implementación basada en Prisma del contrato ProfessionalTenantContextContract.
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaProfessionalTenantContext = void 0;
const prisma_transaction_context_1 = require("../../../../src/shared/database/prisma-transaction-context");
class PrismaProfessionalTenantContext {
    async resolve(params) {
        const { userId, tenantId, tx } = params;
        const db = (0, prisma_transaction_context_1.extractPrismaClientFromContext)(tx);
        const profile = await db.professionalProfile.findUnique({
            where: { userId },
            select: { id: true, verificationStatus: true },
        });
        if (!profile) {
            return {
                professionalProfileId: null,
                profileApproved: false,
                membershipActive: false,
                affiliationId: null,
            };
        }
        const [membership, affiliation] = await Promise.all([
            db.tenantMembership.findUnique({
                where: { userId_tenantId: { userId, tenantId } },
                select: { status: true, tenant: { select: { status: true } } },
            }),
            db.professionalTenantAffiliation.findFirst({
                where: {
                    professionalProfileId: profile.id,
                    tenantId,
                    status: "ACTIVE",
                    tenant: { is: { status: "ACTIVE" } },
                },
                select: { id: true },
            }),
        ]);
        return {
            professionalProfileId: profile.id,
            profileApproved: profile.verificationStatus === "APPROVED",
            membershipActive: membership?.status === "ACTIVE" && membership.tenant?.status === "ACTIVE",
            affiliationId: affiliation?.id ?? null,
        };
    }
}
exports.PrismaProfessionalTenantContext = PrismaProfessionalTenantContext;
