"use strict";
/// ARCHIVO: src/modules/catalog/application/use-cases/update-service-offer.use-case.ts
/// Caso de uso: actualizar una oferta reservable (D4, D5, D7).
///
/// D5: si la oferta ya tiene cualquier cita asociada, los términos contractuales
/// (`price`, `durationMin`, `specialtyId`) quedan inmutables; sólo se permite editar campos
/// descriptivos.
Object.defineProperty(exports, "__esModule", { value: true });
exports.UpdateServiceOfferUseCase = void 0;
const service_offer_entity_1 = require("../../domain/offer/service-offer.entity");
const catalog_errors_1 = require("../../domain/catalog-errors");
const service_offer_dto_1 = require("../dto/service-offer.dto");
class UpdateServiceOfferUseCase {
    constructor(offerRepo, specialtyRepo, professionalSpecialtyRepo, writeContext, appointmentPolicy, transactionRunner) {
        this.offerRepo = offerRepo;
        this.specialtyRepo = specialtyRepo;
        this.professionalSpecialtyRepo = professionalSpecialtyRepo;
        this.writeContext = writeContext;
        this.appointmentPolicy = appointmentPolicy;
        this.transactionRunner = transactionRunner;
    }
    async execute(input) {
        const { userId, tenantId, offerId, data } = input;
        const price = data.price !== undefined ? service_offer_entity_1.ServiceOffer.normalizePrice(data.price) : undefined;
        if (data.durationMin !== undefined) {
            service_offer_entity_1.ServiceOffer.assertDuration(data.durationMin);
        }
        const updated = await this.transactionRunner.run(async (tx) => {
            const ctx = await this.writeContext.resolve({ userId, tenantId, tx });
            if (ctx.professionalProfileId === null ||
                !ctx.profileApproved ||
                !ctx.membershipActive ||
                ctx.affiliationId === null) {
                throw new catalog_errors_1.UnauthorizedAffiliationActionError();
            }
            const professionalProfileId = ctx.professionalProfileId;
            const affiliationId = ctx.affiliationId;
            /// Serialización D5: se toma el lock de fila de la oferta ANTES de leerla y de contar
            /// citas. Appointments adquiere el mismo lock antes de crear una cita, de modo que no
            /// puede colarse una reserva entre la comprobación de citas y la mutación de términos.
            await this.offerRepo.lockForUpdate(offerId, tx);
            /// Ownership estricto (D3): una oferta de otra afiliación o de otro tenant es
            /// indistinguible de una inexistente (404 uniforme, sin filtrar existencia).
            const offer = await this.offerRepo.findById(offerId, tx);
            if (!offer ||
                offer.affiliationId === null ||
                offer.affiliationId !== affiliationId) {
                throw new catalog_errors_1.ServiceOfferNotFoundError();
            }
            if (data.name !== undefined && data.name !== offer.name) {
                const clash = await this.offerRepo.findByNameInAffiliation(affiliationId, data.name, offer.id, tx);
                if (clash) {
                    throw new catalog_errors_1.ServiceOfferNameAlreadyExistsError();
                }
            }
            if (data.specialtyId !== undefined && data.specialtyId !== offer.specialtyId) {
                const specialty = await this.specialtyRepo.findById(data.specialtyId, tx);
                if (!specialty || !specialty.isActive) {
                    throw new catalog_errors_1.SpecialtyInactiveError();
                }
                const eligibility = await this.professionalSpecialtyRepo.findByProfessionalAndSpecialty(professionalProfileId, data.specialtyId, tx);
                if (!eligibility || !eligibility.isApproved()) {
                    throw new catalog_errors_1.UnauthorizedAffiliationActionError("El profesional no tiene aprobada esta especialidad");
                }
            }
            /// D5: sólo se bloquea si algún término contractual cambia efectivamente.
            const termsChanged = offer.termsDiffer({
                durationMin: data.durationMin,
                price,
                specialtyId: data.specialtyId,
            });
            if (termsChanged) {
                const appointmentCount = await this.appointmentPolicy.countByService(offer.id, tx);
                if (appointmentCount > 0) {
                    throw new catalog_errors_1.ServiceImmutableTermsWithAppointmentsError();
                }
            }
            return this.offerRepo.update(offer.id, {
                name: data.name,
                description: data.description,
                durationMin: data.durationMin,
                price,
                specialtyId: data.specialtyId,
            }, tx);
        });
        return (0, service_offer_dto_1.toServiceOfferResponseDTO)(updated);
    }
}
exports.UpdateServiceOfferUseCase = UpdateServiceOfferUseCase;
