"use strict";
/// ARCHIVO: src/modules/catalog/application/use-cases/deactivate-service-offer.use-case.ts
/// Caso de uso: desactivar (soft-delete) una oferta reservable (D4, D5).
///
/// D5: la desactivación se rechaza si existe al menos una cita no terminal
/// (`PENDING`/`CONFIRMED`) cuyo instante de finalización `endDateTime > now`.
Object.defineProperty(exports, "__esModule", { value: true });
exports.DeactivateServiceOfferUseCase = void 0;
const catalog_errors_1 = require("../../domain/catalog-errors");
const service_offer_dto_1 = require("../dto/service-offer.dto");
class DeactivateServiceOfferUseCase {
    constructor(offerRepo, writeContext, appointmentPolicy, transactionRunner) {
        this.offerRepo = offerRepo;
        this.writeContext = writeContext;
        this.appointmentPolicy = appointmentPolicy;
        this.transactionRunner = transactionRunner;
    }
    async execute(input) {
        const { userId, tenantId, offerId } = input;
        const deactivated = await this.transactionRunner.run(async (tx) => {
            const ctx = await this.writeContext.resolve({ userId, tenantId, tx });
            if (ctx.professionalProfileId === null ||
                !ctx.profileApproved ||
                !ctx.membershipActive ||
                ctx.affiliationId === null) {
                throw new catalog_errors_1.UnauthorizedAffiliationActionError();
            }
            const affiliationId = ctx.affiliationId;
            /// Serialización D5: se toma el lock de fila de la oferta ANTES de leerla y de comprobar
            /// citas bloqueantes. Appointments adquiere el mismo lock antes de crear una cita, de modo
            /// que no puede colarse una reserva entre la comprobación y la desactivación.
            await this.offerRepo.lockForUpdate(offerId, tx);
            const offer = await this.offerRepo.findById(offerId, tx);
            if (!offer ||
                offer.affiliationId === null ||
                offer.affiliationId !== affiliationId) {
                throw new catalog_errors_1.ServiceOfferNotFoundError();
            }
            /// Idempotente: una oferta ya desactivada se devuelve sin re-evaluar la política de citas.
            if (!offer.isActive) {
                return offer;
            }
            const blocking = await this.appointmentPolicy.hasBlockingAppointments(offer.id, new Date(), tx);
            if (blocking) {
                throw new catalog_errors_1.ServiceHasPendingAppointmentsError();
            }
            return this.offerRepo.deactivate(offer.id, tx);
        });
        return (0, service_offer_dto_1.toServiceOfferResponseDTO)(deactivated);
    }
}
exports.DeactivateServiceOfferUseCase = DeactivateServiceOfferUseCase;
