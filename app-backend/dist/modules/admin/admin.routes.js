"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createAdminRouter = createAdminRouter;
// admin.routes.ts
const express_1 = require("express");
const admin_controller_1 = require("./admin.controller");
const auth_middleware_1 = require("../../src/middlewares/auth.middleware");
function createAdminRouter(deps) {
    admin_controller_1.AdminController.injectNotificationPublisher(deps.notificationPublisher);
    const router = (0, express_1.Router)();
    router.use(auth_middleware_1.authMiddleware, (0, auth_middleware_1.authorizeRole)("ADMIN"));
    router.patch("/profiles/:profileId/review", admin_controller_1.AdminController.reviewProfessionalProfile);
    router.get("/professionals", admin_controller_1.AdminController.getAllProfiles);
    router.get("/profiles/pending", admin_controller_1.AdminController.getPendingProfiles);
    router.patch("/profiles/:profileId/status", admin_controller_1.AdminController.setProfileStatus);
    router.patch("/:professionalId/specialties/:specialtyId/status", deps.professionalSpecialtyController.setStatus);
    return router;
}
exports.default = createAdminRouter;
