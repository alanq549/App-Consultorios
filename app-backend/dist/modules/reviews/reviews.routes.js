"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const reviews_controller_1 = require("./reviews.controller");
const auth_middleware_1 = require("../../src/middlewares/auth.middleware");
const role_middleware_1 = require("../../src/middlewares/role.middleware");
const resolve_public_tenant_middleware_1 = require("../../src/modules/tenancy/http/resolve-public-tenant.middleware");
const router = (0, express_1.Router)();
router.post("/", auth_middleware_1.authMiddleware, (0, role_middleware_1.requireRole)("CLIENT"), reviews_controller_1.ReviewsController.create);
// Lectura pública del listado de reseñas de un profesional: exige `X-Tenant-ID` válido y una
// afiliación ACTIVE del profesional en ese tenant (404 uniforme si no la tiene).
router.get("/professional/:professionalProfileId", auth_middleware_1.authMiddleware, (0, resolve_public_tenant_middleware_1.resolvePublicTenantMiddleware)(), reviews_controller_1.ReviewsController.getProfessionalReviews);
// Lecturas por propiedad: se acotan al usuario autenticado y no exigen selector de tenant.
router.get("/appointment/:appointmentId", auth_middleware_1.authMiddleware, reviews_controller_1.ReviewsController.getByAppointment);
router.post("/batch/by-appointments", auth_middleware_1.authMiddleware, reviews_controller_1.ReviewsController.getByAppointments);
exports.default = router;
