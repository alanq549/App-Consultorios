"use strict";
/// ARCHIVO: src/modules/catalog/application/use-cases/create-service-offer.use-case.ts
/// Caso de uso: crear una oferta reservable bajo la afiliación del profesional (D3, D4, D7).
Object.defineProperty(exports, "__esModule", { value: true });
exports.CreateServiceOfferUseCase = void 0;
const service_offer_entity_1 = require("../../domain/offer/service-offer.entity");
const catalog_errors_1 = require("../../domain/catalog-errors");
const service_offer_dto_1 = require("../dto/service-offer.dto");
class CreateServiceOfferUseCase {
    constructor(offerRepo, specialtyRepo, professionalSpecialtyRepo, writeContext, transactionRunner) {
        this.offerRepo = offerRepo;
        this.specialtyRepo = specialtyRepo;
        this.professionalSpecialtyRepo = professionalSpecialtyRepo;
        this.writeContext = writeContext;
        this.transactionRunner = transactionRunner;
    }
    async execute(input) {
        const { userId, tenantId, data } = input;
        /// D7 / invariantes de duración: se validan antes de abrir la transacción para no gastar
        /// conexión en payloads inválidos.
        const price = service_offer_entity_1.ServiceOffer.normalizePrice(data.price);
        service_offer_entity_1.ServiceOffer.assertDuration(data.durationMin);
        const created = await this.transactionRunner.run(async (tx) => {
            const ctx = await this.writeContext.resolve({ userId, tenantId, tx });
            if (ctx.professionalProfileId === null ||
                !ctx.profileApproved ||
                !ctx.membershipActive ||
                ctx.affiliationId === null) {
                throw new catalog_errors_1.UnauthorizedAffiliationActionError();
            }
            const professionalProfileId = ctx.professionalProfileId;
            const affiliationId = ctx.affiliationId;
            const specialty = await this.specialtyRepo.findById(data.specialtyId, tx);
            if (!specialty || !specialty.isActive) {
                throw new catalog_errors_1.SpecialtyInactiveError();
            }
            const eligibility = await this.professionalSpecialtyRepo.findByProfessionalAndSpecialty(professionalProfileId, data.specialtyId, tx);
            if (!eligibility || !eligibility.isApproved()) {
                throw new catalog_errors_1.UnauthorizedAffiliationActionError("El profesional no tiene aprobada esta especialidad");
            }
            const existing = await this.offerRepo.findByNameInAffiliation(affiliationId, data.name, undefined, tx);
            if (existing) {
                throw new catalog_errors_1.ServiceOfferNameAlreadyExistsError();
            }
            return this.offerRepo.create({
                name: data.name,
                description: data.description,
                durationMin: data.durationMin,
                price,
                profileId: professionalProfileId,
                affiliationId,
                specialtyId: data.specialtyId,
            }, tx);
        });
        return (0, service_offer_dto_1.toServiceOfferResponseDTO)(created);
    }
}
exports.CreateServiceOfferUseCase = CreateServiceOfferUseCase;
