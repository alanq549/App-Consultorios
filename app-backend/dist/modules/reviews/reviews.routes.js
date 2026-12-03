"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const reviews_controller_1 = require("./reviews.controller");
const auth_middleware_1 = require("../../src/middlewares/auth.middleware");
const role_middleware_1 = require("../../src/middlewares/role.middleware");
const resolve_public_tenant_middleware_1 = require("../../src/modules/tenancy/http/resolve-public-tenant.middleware");
const reviews_outbox_controller_1 = require("./reviews-outbox.controller");
const router = (0, express_1.Router)();
router.post("/", auth_middleware_1.authMiddleware, (0, role_middleware_1.requireRole)("CLIENT"), reviews_controller_1.ReviewsController.create);
router.post("/admin/:reviewId/moderate", auth_middleware_1.authMiddleware, (0, role_middleware_1.requireRole)("ADMIN"), reviews_controller_1.ReviewsController.moderate);
router.get("/admin/rating-outbox/dead", auth_middleware_1.authMiddleware, (0, role_middleware_1.requireRole)("ADMIN"), reviews_outbox_controller_1.ReviewsOutboxController.listDead);
router.post("/admin/rating-outbox/:eventId/redrive", auth_middleware_1.authMiddleware, (0, role_middleware_1.requireRole)("ADMIN"), reviews_outbox_controller_1.ReviewsOutboxController.redrive);
// Lectura pública del listado de reseñas de un profesional: exige `X-Tenant-ID` válido y una
// afiliación ACTIVE del profesional en ese tenant (404 uniforme si no la tiene).
router.get("/professional/:professionalProfileId", auth_middleware_1.authMiddleware, (0, resolve_public_tenant_middleware_1.resolvePublicTenantMiddleware)(), reviews_controller_1.ReviewsController.getProfessionalReviews);
// Lecturas por propiedad: se acotan al usuario autenticado y no exigen selector de tenant.
router.get("/appointment/:appointmentId", auth_middleware_1.authMiddleware, reviews_controller_1.ReviewsController.getByAppointment);
router.post("/batch/by-appointments", auth_middleware_1.authMiddleware, reviews_controller_1.ReviewsController.getByAppointments);
exports.default = router;
