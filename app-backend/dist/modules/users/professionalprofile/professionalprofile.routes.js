"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createProfessionalProfileRouter = createProfessionalProfileRouter;
// src/modules/users/professionalprofile/professionalprofile.routes.ts
const express_1 = require("express");
const professionalprofile_controller_1 = require("./professionalprofile.controller");
const upload_1 = require("../../../src/core/storage/upload");
const auth_middleware_1 = require("../../../src/middlewares/auth.middleware");
const role_middleware_1 = require("../../../src/middlewares/role.middleware");
const resolve_public_tenant_middleware_1 = require("../../../src/modules/tenancy/http/resolve-public-tenant.middleware");
const AppError_1 = require("../../../src/shared/errors/AppError");
const professional_affiliations_routes_1 = __importDefault(require("../../../src/modules/profiles/affiliations/http/professional-affiliations.routes"));
function createProfessionalProfileRouter(deps) {
    const uploadCertificates = (0, upload_1.createUploader)("certificates");
    const router = (0, express_1.Router)();
    const profileTenantNotFoundHandler = (_req, _res, next) => {
        next(new AppError_1.AppError("Perfil profesional no encontrado", 404));
    };
    // Directorio público: requiere X-Tenant-ID, no authMiddleware.
    router.get("/Allprofiles", (0, resolve_public_tenant_middleware_1.resolvePublicTenantMiddleware)(), professionalprofile_controller_1.ProfessionalProfileController.getAllPublic);
    // --------------------
    // Social Links
    // --------------------
    router.post("/social-links", auth_middleware_1.authMiddleware, professionalprofile_controller_1.ProfessionalProfileController.createSocialLink);
    router.patch("/social-links/:id", auth_middleware_1.authMiddleware, professionalprofile_controller_1.ProfessionalProfileController.updateSocialLink);
    router.delete("/social-links/:id", auth_middleware_1.authMiddleware, professionalprofile_controller_1.ProfessionalProfileController.deleteSocialLink);
    // --------------------
    // Certificados
    // --------------------
    router.get("/certificates/:id/download", auth_middleware_1.authMiddleware, professionalprofile_controller_1.ProfessionalProfileController.downloadCertificate);
    router.post("/certificates", auth_middleware_1.authMiddleware, uploadCertificates.single("file"), professionalprofile_controller_1.ProfessionalProfileController.uploadCertificate);
    router.delete("/certificates/:id", auth_middleware_1.authMiddleware, professionalprofile_controller_1.ProfessionalProfileController.deleteCertificate);
    // --------------------
    // Zona horaria del titular (D0-9): solo el propio PROFESSIONAL.
    // --------------------
    router.put("/me/time-zone", auth_middleware_1.authMiddleware, (0, role_middleware_1.requireRole)("PROFESSIONAL"), professionalprofile_controller_1.ProfessionalProfileController.setTimeZone);
    // --------------------
    // Elegibilidad Profesional (Catalog)
    // --------------------
    router.patch("/:professionalId/specialties/:specialtyId/status", auth_middleware_1.authMiddleware, (0, role_middleware_1.requireRole)("ADMIN"), deps.professionalSpecialtyController.setStatus);
    router.post("/specialties/:specialtyId", auth_middleware_1.authMiddleware, (0, auth_middleware_1.authorizeRole)("PROFESSIONAL"), deps.professionalSpecialtyController.requestSpecialty);
    // --------------------
    // Afiliaciones del Profesional
    // --------------------
    router.use("/me/affiliations", professional_affiliations_routes_1.default);
    router.use("/affiliations", professional_affiliations_routes_1.default);
    // Mantener la ruta dinámica al final.
    router.get("/:id", (0, resolve_public_tenant_middleware_1.resolvePublicTenantMiddleware)(profileTenantNotFoundHandler), professionalprofile_controller_1.ProfessionalProfileController.getPublic);
    return router;
}
exports.default = createProfessionalProfileRouter;
