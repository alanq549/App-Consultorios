"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createBookingHoldRouter = createBookingHoldRouter;
const express_1 = require("express");
const resolve_public_tenant_middleware_1 = require("../../../src/modules/tenancy/http/resolve-public-tenant.middleware");
const auth_middleware_1 = require("../../../src/middlewares/auth.middleware");
function createBookingHoldRouter(controller) {
    const router = (0, express_1.Router)();
    router.post("/holds", (0, resolve_public_tenant_middleware_1.resolvePublicTenantMiddleware)(), auth_middleware_1.optionalAuthMiddleware, controller.create);
    router.post("/holds/:id/checkout", (0, resolve_public_tenant_middleware_1.resolvePublicTenantMiddleware)(), auth_middleware_1.optionalAuthMiddleware, controller.createCheckout);
    router.get("/holds/:id", (0, resolve_public_tenant_middleware_1.resolvePublicTenantMiddleware)(), auth_middleware_1.optionalAuthMiddleware, controller.getById);
    return router;
}
