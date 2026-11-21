"use strict";
/// ARCHIVO: src/modules/catalog/application/use-cases/list-professional-public-offers.use-case.ts
/// Caso de uso: proyección pública de las ofertas activas de un profesional en un tenant.
///
/// El alcance se deriva de la afiliación activa (D3): si el profesional no mantiene una afiliación
/// ACTIVE en el tenant, se devuelve `null` para responder 404 uniforme sin revelar su existencia.
Object.defineProperty(exports, "__esModule", { value: true });
exports.ListProfessionalPublicOffersUseCase = void 0;
const public_catalog_dto_1 = require("../dto/public-catalog.dto");
class ListProfessionalPublicOffersUseCase {
    constructor(affiliationChecker, offerRepo) {
        this.affiliationChecker = affiliationChecker;
        this.offerRepo = offerRepo;
    }
    async execute(params) {
        const affiliationId = await this.affiliationChecker.findActiveAffiliationId(params.profileId, params.tenantId);
        if (affiliationId === null) {
            return null;
        }
        const offers = await this.offerRepo.listActiveByAffiliation(affiliationId);
        return offers.map((offer) => (0, public_catalog_dto_1.toPublicServiceOfferDTO)(offer.toSnapshot()));
    }
}
exports.ListProfessionalPublicOffersUseCase = ListProfessionalPublicOffersUseCase;
