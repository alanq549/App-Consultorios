"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
// notifications.routes.ts
const express_1 = require("express");
const notifications_controller_1 = require("./notifications.controller");
const auth_middleware_1 = require("../../src/middlewares/auth.middleware");
const router = (0, express_1.Router)();
router.get("/", auth_middleware_1.authMiddleware, notifications_controller_1.NotificationController.getNotifications);
router.get("/v2", auth_middleware_1.authMiddleware, notifications_controller_1.NotificationController.getNotificationsV2);
router.get("/preferences/email", auth_middleware_1.authMiddleware, notifications_controller_1.NotificationController.getEmailPreferences);
router.put("/preferences/email/:type", auth_middleware_1.authMiddleware, notifications_controller_1.NotificationController.setEmailPreference);
router.put("/:id/read", auth_middleware_1.authMiddleware, notifications_controller_1.NotificationController.markAsRead);
router.put("/read-all", auth_middleware_1.authMiddleware, notifications_controller_1.NotificationController.markAllAsRead);
router.post("/admin/outbox/:eventId/redrive", auth_middleware_1.authMiddleware, (0, auth_middleware_1.authorizeRole)("ADMIN"), notifications_controller_1.NotificationController.redriveProducerEvent);
router.post("/admin/deliveries/:id/redrive", auth_middleware_1.authMiddleware, (0, auth_middleware_1.authorizeRole)("ADMIN"), notifications_controller_1.NotificationController.redriveDelivery);
exports.default = router;
