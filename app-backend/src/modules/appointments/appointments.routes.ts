// src/modules/appointments/appointments.routes.ts
import { Router } from "express";
import { AppointmentsController } from "./appointments.controller";
import { authMiddleware, authorizeRole } from "@/middlewares/auth.middleware";
import { resolvePublicTenantMiddleware } from "@/modules/tenancy/http/resolve-public-tenant.middleware";

const router = Router();

// Superficies de reserva y disponibilidad: requieren X-Tenant-ID y verifican que el profesional
// tenga afiliación ACTIVE en ese tenant. Sin header válido → 400; sin afiliación → 404 uniforme.

// Crear cita
// authMiddleware asegura que el usuario esté autenticado y trae su info en req.user
router.post(
  "/create",
  authMiddleware,
  resolvePublicTenantMiddleware(),
  AppointmentsController.create,
);
// Lecturas propias: sólo devuelven las citas del propio usuario (sin fuga cruzada entre tenants).
router.get("/v2/history", authMiddleware, AppointmentsController.historyV2);
router.get("/v2/upcoming", authMiddleware, AppointmentsController.upcomingV2);
router.get("/history", authMiddleware, AppointmentsController.history);
router.get("/upcoming", authMiddleware, AppointmentsController.upcoming);
router.post("/:id/cancel", authMiddleware, AppointmentsController.cancelByClient);
router.patch("/:id/payment", authMiddleware, AppointmentsController.updatePayment);
router.get("/:id/payment-audit", authMiddleware, AppointmentsController.paymentAudit);
router.post("/admin/outbox/:eventId/redrive", authMiddleware, authorizeRole("ADMIN"), AppointmentsController.redriveOutboxEvent);
router.post("/admin/outbox/:eventId/dead-decision", authMiddleware, authorizeRole("ADMIN"), AppointmentsController.recordOutboxDeadDecision);
router.patch(
  "/:id/status",
  authMiddleware,
  authorizeRole("PROFESSIONAL"),
  AppointmentsController.updateStatus,
);
router.post(
  "/create-guest",
  resolvePublicTenantMiddleware(),
  AppointmentsController.createGuest,
);
router.get(
  "/availability",
  resolvePublicTenantMiddleware(),
  AppointmentsController.availability,
);

// Endpoints de retención y legal hold de invitados (D0-12):
// Exigen autenticación; la autorización se valida a nivel de capabilities de plataforma en el caso de uso.
router.post(
  "/guests/:guestId/hold",
  authMiddleware,
  AppointmentsController.applyLegalHold,
);
router.post(
  "/guests/:guestId/release",
  authMiddleware,
  AppointmentsController.releaseLegalHold,
);
router.post(
  "/guests/:guestId/retry",
  authMiddleware,
  AppointmentsController.retryRetentionJob,
);

export default router;
