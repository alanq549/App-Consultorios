import { Router } from "express";
import { ReviewsController } from "./reviews.controller";
import { authMiddleware } from "@/middlewares/auth.middleware";
import { requireRole } from "@/middlewares/role.middleware";
import { resolvePublicTenantMiddleware } from "@/modules/tenancy/http/resolve-public-tenant.middleware";
import { ReviewsOutboxController } from "./reviews-outbox.controller";

const router = Router();

router.post("/", authMiddleware,requireRole("CLIENT"), ReviewsController.create);
router.post("/admin/:reviewId/moderate", authMiddleware, requireRole("ADMIN"), ReviewsController.moderate);
router.get("/admin/rating-outbox/dead", authMiddleware, requireRole("ADMIN"), ReviewsOutboxController.listDead);
router.post("/admin/rating-outbox/:eventId/redrive", authMiddleware, requireRole("ADMIN"), ReviewsOutboxController.redrive);

// Lectura pública del listado de reseñas de un profesional: exige `X-Tenant-ID` válido y una
// afiliación ACTIVE del profesional en ese tenant (404 uniforme si no la tiene).
router.get(
  "/professional/:professionalProfileId",
  authMiddleware,
  resolvePublicTenantMiddleware(),
  ReviewsController.getProfessionalReviews,
);

// Lecturas por propiedad: se acotan al usuario autenticado y no exigen selector de tenant.
router.get("/appointment/:appointmentId", authMiddleware, ReviewsController.getByAppointment);
router.post("/batch/by-appointments", authMiddleware, ReviewsController.getByAppointments);

export default router;
