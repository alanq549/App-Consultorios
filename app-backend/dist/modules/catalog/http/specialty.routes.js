"use strict";
/// ARCHIVO: src/modules/catalog/http/specialty.routes.ts
/// Enrutador de Specialty. Exporta createSpecialtyRouter(controller) para permitir
/// composición desacoplada desde el wiring raíz, y un default export para compatibilidad
/// con los adaptadores legacy y el wiring de aplicación.
Object.defineProperty(exports, "__esModule", { value: true });
exports.createSpecialtyRouter = createSpecialtyRouter;
const express_1 = require("express");
const auth_middleware_1 = require("../../../src/middlewares/auth.middleware");
const role_middleware_1 = require("../../../src/middlewares/role.middleware");
const resolve_public_tenant_middleware_1 = require("../../../src/modules/tenancy/http/resolve-public-tenant.middleware");
function createSpecialtyRouter(controller) {
    const router = (0, express_1.Router)();
    // Lectura pública de especialidades activas (D1)
    router.get("/", controller.list);
    // Proyección pública de un profesional en un tenant (compatibilidad Fase 3)
    router.get("/professional/:profileId", (0, resolve_public_tenant_middleware_1.resolvePublicTenantMiddleware)(), controller.listByProfessional);
    // Lectura de especialidades desactivadas (solo ADMIN)
    router.get("/soft-deleted", auth_middleware_1.authMiddleware, (0, role_middleware_1.requireRole)("ADMIN"), controller.list_soft_delete);
    router.get("/inactive", auth_middleware_1.authMiddleware, (0, role_middleware_1.requireRole)("ADMIN"), controller.list_soft_delete);
    // Mutaciones de catálogo global (exclusivo ADMIN de plataforma - D1)
    router.post("/", auth_middleware_1.authMiddleware, (0, role_middleware_1.requireRole)("ADMIN"), controller.create);
    router.patch("/:id", auth_middleware_1.authMiddleware, (0, role_middleware_1.requireRole)("ADMIN"), controller.update);
    router.patch("/:id/restore", auth_middleware_1.authMiddleware, (0, role_middleware_1.requireRole)("ADMIN"), controller.restore);
    router.delete("/:id", auth_middleware_1.authMiddleware, (0, role_middleware_1.requireRole)("ADMIN"), controller.remove);
    return router;
}
