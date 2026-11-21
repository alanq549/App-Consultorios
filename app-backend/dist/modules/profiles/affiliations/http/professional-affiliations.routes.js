"use strict";
/// ARCHIVO: src/modules/profiles/affiliations/http/professional-affiliations.routes.ts
/// Rutas HTTP protegidas para profesionales en relación a sus afiliaciones.
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const auth_middleware_1 = require("../../../../src/middlewares/auth.middleware");
const professional_affiliations_controller_1 = require("./professional-affiliations.controller");
const router = (0, express_1.Router)();
// Todas las rutas requieren usuario autenticado
router.use(auth_middleware_1.authMiddleware);
// Solicitar afiliación a un consultorio (Apply)
router.post("/", professional_affiliations_controller_1.ProfessionalAffiliationsController.requestAffiliation);
// Consultar todas mis afiliaciones (con filtro opcional ?tenantId=...)
router.get("/", professional_affiliations_controller_1.ProfessionalAffiliationsController.getMyAffiliations);
// Consultar mi afiliación específica con un tenant
router.get("/:tenantId", professional_affiliations_controller_1.ProfessionalAffiliationsController.getMyAffiliationByTenant);
// Proponer nueva versión de contenido público (Submit Content)
router.post("/:tenantId/revisions", professional_affiliations_controller_1.ProfessionalAffiliationsController.submitContent);
// Retiro voluntario del profesional (Withdraw)
router.post("/:tenantId/withdraw", professional_affiliations_controller_1.ProfessionalAffiliationsController.withdraw);
// Reabrir una postulación rechazada o retirada (Reopen)
router.post("/:tenantId/reopen", professional_affiliations_controller_1.ProfessionalAffiliationsController.reopen);
exports.default = router;
