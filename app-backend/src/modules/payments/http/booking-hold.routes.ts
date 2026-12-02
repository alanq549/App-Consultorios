import { Router } from "express";
import type { BookingHoldController } from "./booking-hold.controller";
import { resolvePublicTenantMiddleware } from "@/modules/tenancy/http/resolve-public-tenant.middleware";
import { optionalAuthMiddleware } from "@/middlewares/auth.middleware";

export function createBookingHoldRouter(controller: BookingHoldController): Router {
  const router = Router();

  router.post(
    "/holds",
    resolvePublicTenantMiddleware(),
    optionalAuthMiddleware,
    controller.create,
  );
  router.post(
    "/holds/:id/checkout",
    resolvePublicTenantMiddleware(),
    optionalAuthMiddleware,
    controller.createCheckout,
  );
  router.get("/holds/:id", resolvePublicTenantMiddleware(), optionalAuthMiddleware, controller.getById);

  return router;
}
