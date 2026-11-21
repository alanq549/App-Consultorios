"use strict";
/// ARCHIVO: src/modules/catalog/application/dto/public-catalog.dto.ts
/// DTOs para la exposición pública y segura del catálogo (Misión 6).
/// Garantizan el aislamiento por tenant y ocultan estados administrativos.
Object.defineProperty(exports, "__esModule", { value: true });
exports.toPublicSpecialtyDTO = toPublicSpecialtyDTO;
exports.toProfessionalPublicSpecialtyDTO = toProfessionalPublicSpecialtyDTO;
exports.toPublicServiceOfferDTO = toPublicServiceOfferDTO;
const service_offer_entity_1 = require("../../domain/offer/service-offer.entity");
function toPublicSpecialtyDTO(specialty) {
    return {
        id: specialty.id,
        name: specialty.name,
        description: specialty.description ?? null,
    };
}
function toProfessionalPublicSpecialtyDTO(record) {
    return {
        specialtyId: record.specialtyId,
        name: record.specialty.name,
        description: record.specialty.description ?? null,
        specialty: {
            id: record.specialty.id,
            name: record.specialty.name,
            description: record.specialty.description ?? null,
        },
    };
}
function toPublicServiceOfferDTO(offer) {
    return {
        id: offer.id,
        name: offer.name,
        description: offer.description,
        durationMin: offer.durationMin,
        price: service_offer_entity_1.ServiceOffer.formatPrice(offer.price),
        specialtyId: offer.specialtyId,
        specialty: offer.specialty ?? null,
    };
}
