"use strict";
/// ARCHIVO: src/modules/tenancy/http/tenancy.controller.ts
/// Controlador HTTP para gestionar endpoints relacionados con el contexto del tenant.
///
/// Propósito: Recibir peticiones HTTP para obtener el contexto del tenant activo:
/// - Lectura y validación de la cabecera `X-Tenant-ID`.
/// - Verificación de la autenticación del usuario (`req.user`).
/// - Delegación de la lógica de negocio al caso de uso `GetCurrentTenantUseCase`.
/// - Manejo centralizado de respuestas HTTP (200, 400, 401) y propagación de errores mediante `next()`.
Object.defineProperty(exports, "__esModule", { value: true });
exports.TenancyController = void 0;
const get_current_tenant_use_case_1 = require("../../../src/modules/tenancy/application/use-cases/get-current-tenant-use-case");
const prisma_tenant_context_repository_1 = require("../../../src/modules/tenancy/infrastructure/prisma/prisma-tenant-context-repository");
const tenancy_dto_1 = require("../../../src/modules/tenancy/http/tenancy.dto");
const tenancy_errors_1 = require("../../../src/modules/tenancy/domain/tenancy-errors");
// Inicialización de la infraestructura y caso de uso (singleton a nivel de módulo).
const tenantContextRepository = new prisma_tenant_context_repository_1.PrismaTenantContextRepository();
const getCurrentTenantUseCase = new get_current_tenant_use_case_1.GetCurrentTenantUseCase(tenantContextRepository);
/**
 * Controlador que expone los endpoints HTTP del módulo de tenancy.
 */
class TenancyController {
    /// Obtiene y retorna los datos del tenant y la membresía del usuario autenticado.
    /// 
    /// Respuestas HTTP:
    /// - 200 OK: Retorna `TenantContextRecord`.
    /// - 400 Bad Request: La cabecera `X-Tenant-ID` falta o no es un entero positivo válido.
    /// - 401 Unauthorized: El usuario no se encuentra autenticado en la petición.
    /// - 403 Forbidden / Errores de negocio: Propagados a Express a través de `next(error)`.
    static async getCurrent(req, res, next) {
        // 1. Extrae y valida el ID del tenant enviado en el encabezado HTTP.
        const tenantId = (0, tenancy_dto_1.parseTenantId)(req.get(tenancy_dto_1.TENANT_SELECTOR_HEADER));
        if (tenantId === null) {
            return res.status(400).json({
                message: tenancy_dto_1.INVALID_TENANT_SELECTOR_MESSAGE,
            });
        }
        // 2. Comprueba que el usuario haya sido autenticado previamente por un middleware.
        if (!req.user) {
            return res.status(401).json({
                message: "No autenticado",
            });
        }
        try {
            // 3. Ejecuta el caso de uso para recuperar y validar el contexto activo.
            const context = await getCurrentTenantUseCase.execute(req.user.id, tenantId);
            return res.status(200).json(context);
        }
        catch (error) {
            // 4. Manejo de errores de negocio específicos del módulo de tenancy.
            if (error instanceof tenancy_errors_1.TenantContextUnavailableError) {
                return res.status(403).json({
                    message: error.message,
                });
            }
            // 5. Propagación de otros errores a la capa superior de Express para manejo global.
            return next(error);
        }
    }
}
exports.TenancyController = TenancyController;
