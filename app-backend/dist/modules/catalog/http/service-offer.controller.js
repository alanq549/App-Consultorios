"use strict";
/// ARCHIVO: src/modules/catalog/http/service-offer.controller.ts
/// Controlador HTTP de ofertas reservables (Catalog, Misión 4).
/// Recibe los casos de uso por inyección de dependencias y traduce errores de dominio a HTTP.
Object.defineProperty(exports, "__esModule", { value: true });
exports.ServiceOfferController = void 0;
const service_offer_dto_1 = require("../application/dto/service-offer.dto");
const catalog_error_mapper_1 = require("./catalog-error-mapper");
class ServiceOfferController {
    constructor(deps) {
        this.deps = deps;
        this.create = async (req, res) => {
            try {
                const data = service_offer_dto_1.CreateServiceOfferSchema.parse(req.body);
                const tenantId = res.locals.tenantId;
                const offer = await this.deps.createServiceOfferUseCase.execute({
                    userId: req.user.id,
                    tenantId,
                    data,
                });
                res.status(201).json(offer);
            }
            catch (err) {
                throw (0, catalog_error_mapper_1.mapCatalogErrorToHttp)(err);
            }
        };
        this.update = async (req, res) => {
            try {
                const offerId = Number(req.params.id);
                const data = service_offer_dto_1.UpdateServiceOfferSchema.parse(req.body);
                const tenantId = res.locals.tenantId;
                const offer = await this.deps.updateServiceOfferUseCase.execute({
                    userId: req.user.id,
                    tenantId,
                    offerId,
                    data,
                });
                res.json(offer);
            }
            catch (err) {
                throw (0, catalog_error_mapper_1.mapCatalogErrorToHttp)(err);
            }
        };
        this.remove = async (req, res) => {
            try {
                const offerId = Number(req.params.id);
                const tenantId = res.locals.tenantId;
                await this.deps.deactivateServiceOfferUseCase.execute({
                    userId: req.user.id,
                    tenantId,
                    offerId,
                });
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
                const offers = await this.deps.listProfessionalPublicOffersUseCase.execute({
                    profileId,
                    tenantId,
                });
                if (offers === null) {
                    res.status(404).json({ message: "Perfil profesional no encontrado" });
                    return;
                }
                res.json(offers);
            }
            catch (err) {
                throw (0, catalog_error_mapper_1.mapCatalogErrorToHttp)(err);
            }
        };
    }
}
exports.ServiceOfferController = ServiceOfferController;
