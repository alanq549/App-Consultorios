"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.seedPaymentsSandbox = seedPaymentsSandbox;
const prisma_1 = __importDefault(require("../shared/database/prisma"));
const TENANT_SLUG = "payments-sandbox";
const SECRET_VAULT_REF = "mp-test-tenant";
const APPROVED_BY = "seed:payments-sandbox";
async function seedPaymentsSandbox() {
    if (process.env.NODE_ENV === "production") {
        throw new Error("PAYMENTS_SANDBOX_SEED no está permitido en producción.");
    }
    const merchantId = process.env.ID_Vendedor?.trim();
    const accessToken = process.env.PAYEE_SECRET_MP_TEST_TENANT?.trim();
    if (!merchantId || !/^\d+$/.test(merchantId)) {
        throw new Error("ID_Vendedor debe contener el ID numérico del vendedor de prueba.");
    }
    if (!accessToken) {
        throw new Error("PAYEE_SECRET_MP_TEST_TENANT debe contener el Access Token seleccionado en el entorno Prueba de Mercado Pago.");
    }
    await prisma_1.default.$transaction(async (tx) => {
        const tenant = await tx.tenant.upsert({
            where: { slug: TENANT_SLUG },
            update: {},
            create: {
                name: "Consultorios Payments Sandbox",
                slug: TENANT_SLUG,
                status: "ACTIVE",
            },
        });
        const connections = await tx.payeeConnection.findMany({
            where: {
                payeeScope: "TENANT",
                payeeId: tenant.id,
                provider: "MERCADO_PAGO",
                environment: "TEST",
            },
            take: 2,
        });
        if (connections.length > 1) {
            throw new Error("Hay más de una PayeeConnection TEST de Mercado Pago para el tenant sandbox.");
        }
        const existingConnection = connections[0];
        if (existingConnection &&
            (existingConnection.merchantId !== merchantId ||
                existingConnection.secretVaultRef !== SECRET_VAULT_REF ||
                existingConnection.status !== "ACTIVE")) {
            throw new Error("La PayeeConnection sandbox existente no coincide con la configuración esperada; revísala manualmente.");
        }
        const connection = existingConnection ??
            (await tx.payeeConnection.create({
                data: {
                    payeeScope: "TENANT",
                    payeeId: tenant.id,
                    tenantId: tenant.id,
                    provider: "MERCADO_PAGO",
                    merchantId,
                    secretVaultRef: SECRET_VAULT_REF,
                    status: "ACTIVE",
                    scopes: ["checkout_pro", "read_payments"],
                    environment: "TEST",
                },
            }));
        const policies = await tx.collectionPolicy.findMany({
            where: {
                tenantId: tenant.id,
                serviceId: null,
                affiliationId: null,
                professionalProfileId: null,
                precedence: "TENANT",
            },
            take: 2,
        });
        if (policies.length > 1) {
            throw new Error("Hay más de una política TENANT para el tenant sandbox.");
        }
        if (policies[0]) {
            const policy = policies[0];
            if (policy.payeeConnectionId !== connection.id ||
                policy.payeeScope !== "TENANT" ||
                policy.payeeId !== tenant.id ||
                policy.policyType !== "TENANT_COLLECTS" ||
                !policy.isActive) {
                throw new Error("La política de cobro sandbox existente no coincide con la conexión esperada; revísala manualmente.");
            }
        }
        else {
            await tx.collectionPolicy.create({
                data: {
                    tenantId: tenant.id,
                    precedence: "TENANT",
                    policyType: "TENANT_COLLECTS",
                    policyVersion: 1,
                    payeeScope: "TENANT",
                    payeeId: tenant.id,
                    payeeConnectionId: connection.id,
                    effectiveFrom: new Date("2026-01-01T00:00:00.000Z"),
                    approvedByActorRef: APPROVED_BY,
                    isActive: true,
                },
            });
        }
        const professional = await tx.user.findUnique({
            where: { email: "juan.cardiologo@test.com" },
            select: {
                id: true,
                professionalProfile: {
                    select: {
                        id: true,
                        description: true,
                        specialties: {
                            where: { status: "APPROVED" },
                            select: { specialtyId: true },
                            take: 1,
                        },
                    },
                },
            },
        });
        const professionalProfile = professional?.professionalProfile;
        const specialtyId = professionalProfile?.specialties[0]?.specialtyId;
        if (!professional || !professionalProfile || !specialtyId) {
            throw new Error("El seed sandbox requiere el perfil aprobado juan.cardiologo@test.com.");
        }
        await tx.tenantMembership.upsert({
            where: {
                userId_tenantId: {
                    userId: professional.id,
                    tenantId: tenant.id,
                },
            },
            update: { status: "ACTIVE" },
            create: {
                userId: professional.id,
                tenantId: tenant.id,
                role: "MEMBER",
                status: "ACTIVE",
            },
        });
        const affiliation = await tx.professionalTenantAffiliation.upsert({
            where: {
                professionalProfileId_tenantId: {
                    professionalProfileId: professionalProfile.id,
                    tenantId: tenant.id,
                },
            },
            update: { status: "ACTIVE" },
            create: {
                professionalProfileId: professionalProfile.id,
                tenantId: tenant.id,
                status: "ACTIVE",
            },
        });
        const approvedRevision = await tx.professionalAffiliationRevision.findFirst({
            where: {
                affiliationId: affiliation.id,
                status: "APPROVED",
            },
            select: { id: true },
        });
        if (!approvedRevision) {
            const latestRevision = await tx.professionalAffiliationRevision.findFirst({
                where: { affiliationId: affiliation.id },
                orderBy: { revisionNumber: "desc" },
                select: { revisionNumber: true },
            });
            await tx.professionalAffiliationRevision.create({
                data: {
                    affiliationId: affiliation.id,
                    revisionNumber: (latestRevision?.revisionNumber ?? 0) + 1,
                    status: "APPROVED",
                    description: professionalProfile.description ||
                        "Especialista en cardiología (Sandbox Mercado Pago)",
                    submittedByUserId: professional.id,
                    reviewedByUserId: professional.id,
                    reviewedAt: new Date(),
                },
            });
        }
        const sandboxServiceName = "Consulta Sandbox Mercado Pago";
        const existingService = await tx.service.findFirst({
            where: {
                affiliationId: affiliation.id,
                name: sandboxServiceName,
            },
        });
        if (existingService) {
            await tx.service.update({
                where: { id: existingService.id },
                data: {
                    description: "Consulta de prueba para Checkout Pro",
                    durationMin: 60,
                    price: 750,
                    isActive: true,
                    profileId: professionalProfile.id,
                    specialtyId,
                },
            });
        }
        else {
            await tx.service.create({
                data: {
                    name: sandboxServiceName,
                    description: "Consulta de prueba para Checkout Pro",
                    durationMin: 60,
                    price: 750,
                    isActive: true,
                    profileId: professionalProfile.id,
                    affiliationId: affiliation.id,
                    specialtyId,
                },
            });
        }
        console.log(`[SEED] Payments sandbox listo: tenantId=${tenant.id}, secretVaultRef=${SECRET_VAULT_REF}`);
    });
}
