"use strict";
/// ARCHIVO: src/modules/scheduling/http/schedule.routes.ts
/// Enrutador del CRUD de horarios y de la proyección pública de la agenda, montado en
/// `/api/schedules` (contexto Scheduling, Fase 6).
///
/// - La lectura pública requiere el contexto de tenant (`X-Tenant-ID`): la agenda de un profesional
///   solo se expone en los tenants donde mantiene una afiliación ACTIVE (D0-3).
/// - Las escrituras son exclusivas del profesional titular autenticado; el perfil se deriva de la
///   sesión, nunca del `Schedule` objetivo.
Object.defineProperty(exports, "__esModule", { value: true });
exports.createScheduleRouter = createScheduleRouter;
const express_1 = require("express");
const auth_middleware_1 = require("../../../src/middlewares/auth.middleware");
const role_middleware_1 = require("../../../src/middlewares/role.middleware");
const resolve_public_tenant_middleware_1 = require("../../../src/modules/tenancy/http/resolve-public-tenant.middleware");
function createScheduleRouter(controller) {
    const router = (0, express_1.Router)();
    // Público (cliente). Requiere X-Tenant-ID.
    router.get("/professional/:profileId", (0, resolve_public_tenant_middleware_1.resolvePublicTenantMiddleware)(), controller.listByProfessional);
    // Profesional (titular)
    router.post("/", auth_middleware_1.authMiddleware, (0, role_middleware_1.requireRole)("PROFESSIONAL"), controller.create);
    router.put("/:id", auth_middleware_1.authMiddleware, (0, role_middleware_1.requireRole)("PROFESSIONAL"), controller.update);
    router.delete("/:id", auth_middleware_1.authMiddleware, (0, role_middleware_1.requireRole)("PROFESSIONAL"), controller.remove);
    return router;
}
