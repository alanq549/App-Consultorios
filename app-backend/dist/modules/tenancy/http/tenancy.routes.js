"use strict";
/// ARCHIVO: src/modules/tenancy/http/tenancy.routes.ts
/// Definición de rutas y endpoints HTTP del módulo de tenancy.
///
/// Propósito: Configurar el enrutador de Express (`Router`) para exponer las peticiones
/// asociadas al contexto del tenant, asegurando los endpoints mediante middlewares
/// de autenticación previo a la ejecución de los controladores.
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const auth_middleware_1 = require("../../../src/middlewares/auth.middleware");
const tenancy_controller_1 = require("../../../src/modules/tenancy/http/tenancy.controller");
const tenant_affiliations_routes_1 = __importDefault(require("../../../src/modules/profiles/affiliations/http/tenant-affiliations.routes"));
const router = (0, express_1.Router)();
/// GET /current
/// Protegido por `authMiddleware` (requiere un token/sesión de usuario válida en `req.user`).
/// Retorna la información y contexto del tenant seleccionado en la cabecera 'X-Tenant-ID'.
router.get("/current", auth_middleware_1.authMiddleware, tenancy_controller_1.TenancyController.getCurrent);
/// /affiliations
/// Endpoints para que el OWNER administre las afiliaciones de su tenant.
router.use("/affiliations", tenant_affiliations_routes_1.default);
exports.default = router;
