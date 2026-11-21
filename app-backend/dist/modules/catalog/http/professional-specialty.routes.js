"use strict";
/// ARCHIVO: src/modules/catalog/http/professional-specialty.routes.ts
/// Rutas de elegibilidad ProfessionalSpecialty para Catalog.
Object.defineProperty(exports, "__esModule", { value: true });
exports.createProfessionalSpecialtyRouter = createProfessionalSpecialtyRouter;
const express_1 = require("express");
const auth_middleware_1 = require("../../../src/middlewares/auth.middleware");
function createProfessionalSpecialtyRouter(controller) {
    const router = (0, express_1.Router)();
    // Solicitud de especialidad por profesional autenticado
    router.post("/specialties/:specialtyId", auth_middleware_1.authMiddleware, (0, auth_middleware_1.authorizeRole)("PROFESSIONAL"), controller.requestSpecialty);
    // Alias legado de solicitud
    router.post("/me/specialties/:specialtyId/request", auth_middleware_1.authMiddleware, (0, auth_middleware_1.authorizeRole)("PROFESSIONAL"), controller.requestSpecialty);
    // Revisión de elegibilidad por admin global
    router.patch("/:professionalId/specialties/:specialtyId/status", auth_middleware_1.authMiddleware, (0, auth_middleware_1.authorizeRole)("ADMIN"), controller.setStatus);
    return router;
}
