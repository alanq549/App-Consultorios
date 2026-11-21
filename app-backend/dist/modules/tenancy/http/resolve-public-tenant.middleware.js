"use strict";
/// ARCHIVO: src/modules/tenancy/http/resolve-public-tenant.middleware.ts
/// Middleware de Express para resolver y validar el tenant activo en rutas públicas.
///
/// Propósito: Interceptar peticiones en endpoints públicos que requieren contexto de tenant:
/// - Extrae y valida la cabecera HTTP `X-Tenant-ID`.
/// - Ejecuta el caso de uso `ResolvePublicTenantUseCase` para confirmar que el tenant exista y esté activo.
/// - Almacena el ID del tenant validado en `res.locals.tenantId` para consumo de posteriores handlers.
/// - Propaga errores HTTP (400 si la cabecera es inválida, 404 si el tenant no existe) mediante `next(error)`.
Object.defineProperty(exports, "__esModule", { value: true });
exports.resolvePublicTenantMiddleware = resolvePublicTenantMiddleware;
const AppError_1 = require("../../../src/shared/errors/AppError");
const resolve_public_tenant_use_case_1 = require("../../../src/modules/tenancy/application/use-cases/resolve-public-tenant-use-case");
const prisma_public_tenant_repository_1 = require("../../../src/modules/tenancy/infrastructure/prisma/prisma-public-tenant-repository");
const tenancy_dto_1 = require("../../../src/modules/tenancy/http/tenancy.dto");
// Inicialización de la infraestructura y caso de uso para resolución pública (singleton a nivel de módulo).
const publicTenantRepository = new prisma_public_tenant_repository_1.PrismaPublicTenantRepository();
const resolvePublicTenantUseCase = new resolve_public_tenant_use_case_1.ResolvePublicTenantUseCase(publicTenantRepository);
/**
 * Middleware para validar el header de selección de tenant en solicitudes públicas sin requerir autenticación de usuario.
 */
function resolvePublicTenantMiddleware(onTenantNotFound) {
    return async (req, res, next) => {
        const tenantId = (0, tenancy_dto_1.parseTenantId)(req.get(tenancy_dto_1.TENANT_SELECTOR_HEADER));
        if (tenantId === null) {
            next(new AppError_1.AppError("Invalid tenant selector", 400));
            return;
        }
        try {
            const tenant = await resolvePublicTenantUseCase.execute(tenantId);
            res.locals.tenantId = tenant.id;
            next();
        }
        catch (error) {
            if (error instanceof AppError_1.AppError &&
                error.code === "PUBLIC_TENANT_NOT_FOUND" &&
                onTenantNotFound) {
                onTenantNotFound(req, res, next);
                return;
            }
            next(error);
        }
    };
}
