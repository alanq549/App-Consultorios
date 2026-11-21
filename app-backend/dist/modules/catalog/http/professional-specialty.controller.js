"use strict";
/// ARCHIVO: src/modules/catalog/http/professional-specialty.controller.ts
/// Controlador HTTP de Catalog para la gestión de elegibilidad profesional (ProfessionalSpecialty).
Object.defineProperty(exports, "__esModule", { value: true });
exports.ProfessionalSpecialtyController = void 0;
const catalog_errors_1 = require("../domain/catalog-errors");
const catalog_error_mapper_1 = require("./catalog-error-mapper");
class ProfessionalSpecialtyController {
    constructor(requestSpecialtyUseCase, reviewSpecialtyUseCase, profileLookup) {
        this.requestSpecialtyUseCase = requestSpecialtyUseCase;
        this.reviewSpecialtyUseCase = reviewSpecialtyUseCase;
        this.profileLookup = profileLookup;
        this.requestSpecialty = async (req, res, next) => {
            try {
                if (!req.user) {
                    return res.status(401).json({
                        message: "Usuario no autenticado",
                    });
                }
                const specialtyId = Number(req.params.specialtyId);
                if (isNaN(specialtyId)) {
                    return res.status(400).json({
                        message: "specialtyId inválido",
                    });
                }
                const professionalProfileId = await this.profileLookup.findProfileIdByUserId(req.user.id);
                if (!professionalProfileId) {
                    return res.status(404).json({
                        message: "Perfil profesional no encontrado",
                    });
                }
                const result = await this.requestSpecialtyUseCase.execute({
                    professionalId: professionalProfileId,
                    specialtyId,
                });
                return res.status(201).json({
                    message: "Solicitud de especialidad enviada",
                    data: result,
                });
            }
            catch (error) {
                if (error instanceof catalog_errors_1.CatalogDomainError) {
                    const httpError = (0, catalog_error_mapper_1.mapCatalogErrorToHttp)(error);
                    if (next) {
                        return next(httpError);
                    }
                    return res.status(httpError.statusCode).json({ message: httpError.message });
                }
                // Propagar errores inesperados (P2 - Finding 4) al middleware estándar de errores
                if (next) {
                    return next(error);
                }
                return res.status(500).json({ message: "Error interno del servidor" });
            }
        };
        this.setStatus = async (req, res, next) => {
            try {
                const professionalId = Number(req.params.professionalId);
                const specialtyId = Number(req.params.specialtyId);
                const { status } = req.body;
                if (isNaN(professionalId) || isNaN(specialtyId)) {
                    return res.status(400).json({
                        message: "IDs inválidos",
                    });
                }
                const result = await this.reviewSpecialtyUseCase.execute({
                    professionalId,
                    specialtyId,
                    status: status,
                });
                return res.json({
                    message: "Estado de especialidad actualizado",
                    data: result,
                });
            }
            catch (error) {
                if (error instanceof catalog_errors_1.CatalogDomainError) {
                    const httpError = (0, catalog_error_mapper_1.mapCatalogErrorToHttp)(error);
                    if (next) {
                        return next(httpError);
                    }
                    return res.status(httpError.statusCode).json({ message: httpError.message });
                }
                // Propagar errores inesperados al middleware estándar de errores
                if (next) {
                    return next(error);
                }
                return res.status(500).json({ message: "Error interno del servidor" });
            }
        };
    }
}
exports.ProfessionalSpecialtyController = ProfessionalSpecialtyController;
