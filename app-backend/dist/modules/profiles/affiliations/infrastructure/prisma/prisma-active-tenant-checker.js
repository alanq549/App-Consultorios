"use strict";
/// ARCHIVO: src/modules/profiles/affiliations/infrastructure/prisma/prisma-active-tenant-checker.ts
/// Implementación basada en Prisma del puerto ActiveTenantChecker.
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaActiveTenantChecker = void 0;
const prisma_1 = __importDefault(require("../../../../../src/shared/database/prisma"));
class PrismaActiveTenantChecker {
    constructor(client = prisma_1.default) {
        this.client = client;
    }
    /**
     * Determina si el tenant existe y su status es ACTIVE.
     */
    async isActiveTenant(tenantId) {
        const tenant = await this.client.tenant.findFirst({
            where: {
                id: tenantId,
                status: "ACTIVE",
            },
            select: {
                id: true,
            },
        });
        return Boolean(tenant);
    }
}
exports.PrismaActiveTenantChecker = PrismaActiveTenantChecker;
