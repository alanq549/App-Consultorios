"use strict";
/// ARCHIVO: src/modules/catalog/application/dto/service-offer.dto.ts
/// Contratos de entrada/salida de la oferta reservable (D3, D5, D7).
Object.defineProperty(exports, "__esModule", { value: true });
exports.UpdateServiceOfferSchema = exports.CreateServiceOfferSchema = void 0;
exports.toServiceOfferResponseDTO = toServiceOfferResponseDTO;
const zod_1 = require("zod");
const service_offer_entity_1 = require("../../domain/offer/service-offer.entity");
/// D7: la entrada acepta string o número positivo con un máximo de 2 decimales.
/// La normalización canónica (rechazo sin redondeo) la aplica `ServiceOffer.normalizePrice`.
const priceInputSchema = zod_1.z.union([zod_1.z.string(), zod_1.z.number()]);
exports.CreateServiceOfferSchema = zod_1.z.object({
    name: zod_1.z.string().trim().min(3).max(120),
    description: zod_1.z.string().trim().min(5).max(500),
    durationMin: zod_1.z
        .number()
        .int()
        .positive()
        .max(service_offer_entity_1.OFFER_MAX_DURATION_MIN)
        .refine((value) => value % service_offer_entity_1.OFFER_SLOT_MINUTES === 0, {
        message: "durationMin debe ser múltiplo de 15 minutos",
    }),
    price: priceInputSchema,
    specialtyId: zod_1.z.number().int().positive(),
});
exports.UpdateServiceOfferSchema = zod_1.z.object({
    name: zod_1.z.string().trim().min(3).max(120).optional(),
    description: zod_1.z.string().trim().min(5).max(500).optional(),
    durationMin: zod_1.z
        .number()
        .int()
        .positive()
        .max(service_offer_entity_1.OFFER_MAX_DURATION_MIN)
        .refine((value) => value % service_offer_entity_1.OFFER_SLOT_MINUTES === 0, {
        message: "durationMin debe ser múltiplo de 15 minutos",
    })
        .optional(),
    price: priceInputSchema.optional(),
    specialtyId: zod_1.z.number().int().positive().optional(),
});
function toServiceOfferResponseDTO(offer) {
    const snapshot = offer.toSnapshot();
    return {
        id: snapshot.id,
        name: snapshot.name,
        description: snapshot.description,
        durationMin: snapshot.durationMin,
        price: service_offer_entity_1.ServiceOffer.formatPrice(snapshot.price),
        isActive: snapshot.isActive,
        profileId: snapshot.profileId,
        affiliationId: snapshot.affiliationId,
        specialtyId: snapshot.specialtyId,
        specialty: snapshot.specialty ?? null,
        createdAt: snapshot.createdAt.toISOString(),
        updatedAt: snapshot.updatedAt.toISOString(),
    };
}
