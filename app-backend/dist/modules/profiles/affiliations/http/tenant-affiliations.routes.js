"use strict";
/// ARCHIVO: src/modules/profiles/affiliations/http/tenant-affiliations.routes.ts
/// Rutas HTTP para la gestión de afiliaciones por parte del OWNER de un consultorio.
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const auth_middleware_1 = require("../../../../src/middlewares/auth.middleware");
const tenant_affiliations_controller_1 = require("./tenant-affiliations.controller");
const router = (0, express_1.Router)();
// Todas las rutas de administración de afiliaciones del tenant requieren autenticación
router.use(auth_middleware_1.authMiddleware);
// Listar afiliaciones del consultorio
router.get("/", tenant_affiliations_controller_1.TenantAffiliationsController.list);
// Consultar detalle completo de una afiliación
router.get("/:affiliationId", tenant_affiliations_controller_1.TenantAffiliationsController.getById);
// Evaluar (aprobar/rechazar) una revisión de contenido
router.post("/:affiliationId/revisions/:revisionId/review", tenant_affiliations_controller_1.TenantAffiliationsController.reviewRevision);
// Suspender una afiliación activa
router.post("/:affiliationId/suspend", tenant_affiliations_controller_1.TenantAffiliationsController.suspend);
// Reactivar una afiliación suspendida
router.post("/:affiliationId/reactivate", tenant_affiliations_controller_1.TenantAffiliationsController.reactivate);
// Retiro administrativo de una afiliación
router.post("/:affiliationId/withdraw", tenant_affiliations_controller_1.TenantAffiliationsController.withdraw);
exports.default = router;
