/// ARCHIVO: src/modules/scheduling/http/schedule.routes.ts
/// Enrutador del CRUD de horarios y de la proyección pública de la agenda, montado en
/// `/api/schedules` (contexto Scheduling, Fase 6).
///
/// - La lectura pública requiere el contexto de tenant (`X-Tenant-ID`): la agenda de un profesional
///   solo se expone en los tenants donde mantiene una afiliación ACTIVE (D0-3).
/// - Las escrituras son exclusivas del profesional titular autenticado; el perfil se deriva de la
///   sesión, nunca del `Schedule` objetivo.

import { Router } from "express";
import { ScheduleController } from "./schedule.controller";
import { authMiddleware } from "@/middlewares/auth.middleware";
import { requireRole } from "@/middlewares/role.middleware";
import { resolvePublicTenantMiddleware } from "@/modules/tenancy/http/resolve-public-tenant.middleware";

export function createScheduleRouter(controller: ScheduleController): Router {
  const router = Router();

  // Público (cliente). Requiere X-Tenant-ID.
  router.get(
    "/professional/:profileId",
    resolvePublicTenantMiddleware(),
    controller.listByProfessional,
  );

  // Profesional (titular)
  router.post("/", authMiddleware, requireRole("PROFESSIONAL"), controller.create);

  router.put("/:id", authMiddleware, requireRole("PROFESSIONAL"), controller.update);

  router.delete(
    "/:id",
    authMiddleware,
    requireRole("PROFESSIONAL"),
    controller.remove,
  );

  return router;
}
