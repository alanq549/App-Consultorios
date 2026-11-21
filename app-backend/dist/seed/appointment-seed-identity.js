"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildAppointmentSeedLookup = buildAppointmentSeedLookup;
/** Stable idempotency lookup for a demo appointment, scoped to one UTC-encoded civil day. */
function buildAppointmentSeedLookup(identity) {
    const year = identity.civilDate.getUTCFullYear();
    const month = identity.civilDate.getUTCMonth();
    const day = identity.civilDate.getUTCDate();
    const dayStart = new Date(Date.UTC(year, month, day));
    const nextDay = new Date(Date.UTC(year, month, day + 1));
    return {
        clientProfileId: identity.clientProfileId,
        professionalProfileId: identity.professionalProfileId,
        serviceId: identity.serviceId,
        startMin: identity.startMin,
        date: { gte: dayStart, lt: nextDay },
        status: { not: "CANCELLED" },
    };
}
