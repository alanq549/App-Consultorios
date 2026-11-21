"use strict";
/// ARCHIVO: src/modules/catalog/http/service-offer.routes.ts
/// Enrutador de ofertas reservables montado en `/api/services` (Catalog, Misión 4).
///
/// Todas las operaciones requieren el contexto de tenant (`X-Tenant-ID`): el catálogo público lo
/// usa para derivar el alcance y las escrituras lo usan para la autorización D4.
Object.defineProperty(exports, "__esModule", { value: true });
exports.createServiceOfferRouter = createServiceOfferRouter;
const express_1 = require("express");
const auth_middleware_1 = require("../../../src/middlewares/auth.middleware");
const role_middleware_1 = require("../../../src/middlewares/role.middleware");
const resolve_public_tenant_middleware_1 = require("../../../src/modules/tenancy/http/resolve-public-tenant.middleware");
function createServiceOfferRouter(controller) {
    const router = (0, express_1.Router)();
    // Lectura pública del catálogo de un profesional en el tenant seleccionado.
    router.get("/professional/:profileId", (0, resolve_public_tenant_middleware_1.resolvePublicTenantMiddleware)(), controller.listByProfessional);
    // Escrituras exclusivas del profesional titular (D4).
    router.post("/", auth_middleware_1.authMiddleware, (0, role_middleware_1.requireRole)("PROFESSIONAL"), (0, resolve_public_tenant_middleware_1.resolvePublicTenantMiddleware)(), controller.create);
    router.patch("/:id", auth_middleware_1.authMiddleware, (0, role_middleware_1.requireRole)("PROFESSIONAL"), (0, resolve_public_tenant_middleware_1.resolvePublicTenantMiddleware)(), controller.update);
    router.delete("/:id", auth_middleware_1.authMiddleware, (0, role_middleware_1.requireRole)("PROFESSIONAL"), (0, resolve_public_tenant_middleware_1.resolvePublicTenantMiddleware)(), controller.remove);
    return router;
}
