"use strict";
/// ARCHIVO: src/modules/catalog/http/specialty.controller.ts
/// Controlador HTTP puro para la administración de la taxonomía Specialty en Catalog.
/// Desacoplado de infraestructura: recibe los casos de uso por inyección de dependencias.
Object.defineProperty(exports, "__esModule", { value: true });
exports.SpecialtyController = void 0;
const specialty_dto_1 = require("../application/dto/specialty.dto");
const catalog_error_mapper_1 = require("./catalog-error-mapper");
class SpecialtyController {
    constructor(deps) {
        this.deps = deps;
        this.create = async (req, res) => {
            try {
                const data = specialty_dto_1.CreateSpecialtySchema.parse(req.body);
                const specialty = await this.deps.createSpecialtyUseCase.execute(data);
                res.status(201).json(specialty);
            }
            catch (err) {
                throw (0, catalog_error_mapper_1.mapCatalogErrorToHttp)(err);
            }
        };
        this.list = async (_req, res) => {
            try {
                const specialties = await this.deps.listActiveSpecialtiesUseCase.execute();
                res.json(specialties);
            }
            catch (err) {
                throw (0, catalog_error_mapper_1.mapCatalogErrorToHttp)(err);
            }
        };
        this.list_soft_delete = async (_req, res) => {
            try {
                const specialties = await this.deps.listInactiveSpecialtiesUseCase.execute();
                res.status(200).json(specialties);
            }
            catch (err) {
                throw (0, catalog_error_mapper_1.mapCatalogErrorToHttp)(err);
            }
        };
        this.update = async (req, res) => {
            try {
                const id = Number(req.params.id);
                const data = specialty_dto_1.UpdateSpecialtySchema.parse(req.body);
                const specialty = await this.deps.updateSpecialtyUseCase.execute(id, data);
                res.json(specialty);
            }
            catch (err) {
                throw (0, catalog_error_mapper_1.mapCatalogErrorToHttp)(err);
            }
        };
        this.restore = async (req, res) => {
            try {
                const id = Number(req.params.id);
                const specialty = await this.deps.restoreSpecialtyUseCase.execute(id);
                res.json(specialty);
            }
            catch (err) {
                throw (0, catalog_error_mapper_1.mapCatalogErrorToHttp)(err);
            }
        };
        this.remove = async (req, res) => {
            try {
                const id = Number(req.params.id);
                await this.deps.deactivateSpecialtyUseCase.execute(id);
                res.status(204).send();
            }
            catch (err) {
                throw (0, catalog_error_mapper_1.mapCatalogErrorToHttp)(err);
            }
        };
        this.listByProfessional = async (req, res) => {
            try {
                const profileId = Number(req.params.profileId);
                const tenantId = res.locals.tenantId;
                const specialties = await this.deps.listProfessionalPublicSpecialtiesUseCase.execute({
                    profileId,
                    tenantId,
                });
                if (specialties === null) {
                    res.status(404).json({
                        message: "Perfil profesional no encontrado",
                    });
                    return;
                }
                res.json(specialties);
            }
            catch (err) {
                throw (0, catalog_error_mapper_1.mapCatalogErrorToHttp)(err);
            }
        };
    }
}
exports.SpecialtyController = SpecialtyController;
