"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
// src/modules/appointments/appointments.routes.ts
const express_1 = require("express");
const appointments_controller_1 = require("./appointments.controller");
const auth_middleware_1 = require("../../src/middlewares/auth.middleware");
const resolve_public_tenant_middleware_1 = require("../../src/modules/tenancy/http/resolve-public-tenant.middleware");
const router = (0, express_1.Router)();
// Superficies de reserva y disponibilidad: requieren X-Tenant-ID y verifican que el profesional
// tenga afiliación ACTIVE en ese tenant. Sin header válido → 400; sin afiliación → 404 uniforme.
// Crear cita
// authMiddleware asegura que el usuario esté autenticado y trae su info en req.user
router.post("/create", auth_middleware_1.authMiddleware, (0, resolve_public_tenant_middleware_1.resolvePublicTenantMiddleware)(), appointments_controller_1.AppointmentsController.create);
// Lecturas propias: sólo devuelven las citas del propio usuario (sin fuga cruzada entre tenants).
router.get("/v2/history", auth_middleware_1.authMiddleware, appointments_controller_1.AppointmentsController.historyV2);
router.get("/v2/upcoming", auth_middleware_1.authMiddleware, appointments_controller_1.AppointmentsController.upcomingV2);
router.get("/history", auth_middleware_1.authMiddleware, appointments_controller_1.AppointmentsController.history);
router.get("/upcoming", auth_middleware_1.authMiddleware, appointments_controller_1.AppointmentsController.upcoming);
router.post("/:id/cancel", auth_middleware_1.authMiddleware, appointments_controller_1.AppointmentsController.cancelByClient);
router.patch("/:id/payment", auth_middleware_1.authMiddleware, appointments_controller_1.AppointmentsController.updatePayment);
router.get("/:id/payment-audit", auth_middleware_1.authMiddleware, appointments_controller_1.AppointmentsController.paymentAudit);
router.post("/admin/outbox/:eventId/redrive", auth_middleware_1.authMiddleware, (0, auth_middleware_1.authorizeRole)("ADMIN"), appointments_controller_1.AppointmentsController.redriveOutboxEvent);
router.post("/admin/outbox/:eventId/dead-decision", auth_middleware_1.authMiddleware, (0, auth_middleware_1.authorizeRole)("ADMIN"), appointments_controller_1.AppointmentsController.recordOutboxDeadDecision);
router.patch("/:id/status", auth_middleware_1.authMiddleware, (0, auth_middleware_1.authorizeRole)("PROFESSIONAL"), appointments_controller_1.AppointmentsController.updateStatus);
router.post("/create-guest", (0, resolve_public_tenant_middleware_1.resolvePublicTenantMiddleware)(), appointments_controller_1.AppointmentsController.createGuest);
router.get("/availability", (0, resolve_public_tenant_middleware_1.resolvePublicTenantMiddleware)(), appointments_controller_1.AppointmentsController.availability);
// Endpoints de retención y legal hold de invitados (D0-12):
// Exigen autenticación; la autorización se valida a nivel de capabilities de plataforma en el caso de uso.
router.post("/guests/:guestId/hold", auth_middleware_1.authMiddleware, appointments_controller_1.AppointmentsController.applyLegalHold);
router.post("/guests/:guestId/release", auth_middleware_1.authMiddleware, appointments_controller_1.AppointmentsController.releaseLegalHold);
router.post("/guests/:guestId/retry", auth_middleware_1.authMiddleware, appointments_controller_1.AppointmentsController.retryRetentionJob);
exports.default = router;
