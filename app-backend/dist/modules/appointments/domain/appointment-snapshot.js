"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.IncompleteAppointmentSnapshotError = void 0;
exports.createAppointmentSnapshot = createAppointmentSnapshot;
class IncompleteAppointmentSnapshotError extends Error {
    constructor() {
        super("No se puede reservar sin los datos comerciales y contextuales completos.");
        this.name = "IncompleteAppointmentSnapshotError";
    }
}
exports.IncompleteAppointmentSnapshotError = IncompleteAppointmentSnapshotError;
function createAppointmentSnapshot(input) {
    const { service, professional, tenantId } = input;
    if (!service.name.trim() ||
        typeof service.description !== "string" ||
        !/^\d+\.\d{2}$/.test(service.price) ||
        !service.currency.trim() ||
        !Number.isInteger(service.durationMin) ||
        service.durationMin <= 0 ||
        !professional.name.trim() ||
        !Number.isInteger(tenantId) ||
        !Number.isInteger(service.affiliationId)) {
        throw new IncompleteAppointmentSnapshotError();
    }
    return {
        serviceNameSnapshot: service.name,
        serviceDescriptionSnapshot: service.description,
        servicePriceSnapshot: service.price,
        serviceCurrencySnapshot: service.currency,
        serviceDurationMinSnapshot: service.durationMin,
        professionalNameSnapshot: professional.name,
        professionalLastNameSnapshot: professional.lastName,
        tenantIdSnapshot: tenantId,
        affiliationIdSnapshot: service.affiliationId,
    };
}
