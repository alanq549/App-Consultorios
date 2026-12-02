// notifications.routes.ts
import { Router } from "express";
import { NotificationController } from "./notifications.controller";
import { authMiddleware, authorizeRole } from "@/middlewares/auth.middleware";

const router = Router();

router.get("/", authMiddleware, NotificationController.getNotifications);
router.get("/v2", authMiddleware, NotificationController.getNotificationsV2);
router.get("/preferences/email", authMiddleware, NotificationController.getEmailPreferences);
router.put("/preferences/email/:type", authMiddleware, NotificationController.setEmailPreference);
router.put("/:id/read", authMiddleware, NotificationController.markAsRead);
router.put("/read-all", authMiddleware, NotificationController.markAllAsRead);
router.post("/admin/outbox/:eventId/redrive", authMiddleware, authorizeRole("ADMIN"), NotificationController.redriveProducerEvent);
router.post("/admin/deliveries/:id/redrive", authMiddleware, authorizeRole("ADMIN"), NotificationController.redriveDelivery);

export default router;
