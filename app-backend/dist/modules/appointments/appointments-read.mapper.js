"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.mapAppointmentReadToDTO = mapAppointmentReadToDTO;
exports.mapAppointmentToDTO = mapAppointmentToDTO;
/** Projects immutable snapshots and removes the other participant's private contact data on list reads. */
function mapAppointmentReadToDTO(appointment, audience, isGuest = false) {
    return mapAppointmentToDTO(appointment, isGuest, undefined, { audience, redactOtherPartyPii: true });
}
function mapAppointmentToDTO(appointment, isGuest = false, serviceSnapshot, options = {}) {
    const specialty = appointment.professional.specialties?.[0]?.specialty || null;
    const hasVerifiedSnapshot = appointment.snapshotStatus === "VERIFIED";
    const service = hasVerifiedSnapshot
        ? {
            id: appointment.serviceId,
            name: appointment.serviceNameSnapshot,
            description: appointment.serviceDescriptionSnapshot,
            durationMin: appointment.serviceDurationMinSnapshot,
            price: appointment.servicePriceSnapshot.toFixed(2),
            currency: appointment.serviceCurrencySnapshot,
            valueSource: "HISTORICAL_SNAPSHOT",
        }
        : serviceSnapshot
            ? {
                id: serviceSnapshot.id,
                name: serviceSnapshot.name,
                description: serviceSnapshot.description,
                durationMin: serviceSnapshot.durationMin,
                price: serviceSnapshot.price,
                currency: serviceSnapshot.currency,
                valueSource: "HISTORICAL_SNAPSHOT",
            }
            : {
                id: appointment.service.id,
                name: appointment.service.name,
                description: appointment.service.description,
                durationMin: appointment.service.durationMin,
                price: appointment.service.price.toFixed(2),
                currency: "MXN",
                valueSource: "CURRENT_REFERENCE",
            };
    const professionalIsOtherParty = options.redactOtherPartyPii && options.audience === "CLIENT";
    const clientIsOtherParty = options.redactOtherPartyPii && options.audience === "PROFESSIONAL";
    const client = !isGuest && appointment.clientProfile
        ? {
            id: appointment.clientProfile.id,
            ...(clientIsOtherParty ? {} : {
                name: appointment.clientProfile.name,
                lastName: appointment.clientProfile.lastName,
                avatar: appointment.clientProfile.avatar,
            }),
            user: {
                id: appointment.clientProfile.user.id,
                ...(!clientIsOtherParty ? { email: appointment.clientProfile.user.email } : {}),
            },
        }
        : appointment.guest
            ? {
                id: appointment.guest.id,
                name: appointment.guest.name,
                lastName: null,
                user: { id: 0 },
            }
            : null;
    return {
        id: appointment.id,
        date: appointment.date.toISOString(),
        startMin: appointment.startMin,
        endMin: appointment.endMin,
        notes: appointment.notes,
        status: appointment.status,
        snapshotStatus: appointment.snapshotStatus ?? "LEGACY_UNVERIFIED",
        service,
        professional: {
            id: appointment.professional.id,
            name: hasVerifiedSnapshot ? appointment.professionalNameSnapshot : appointment.professional.name,
            lastName: hasVerifiedSnapshot ? appointment.professionalLastNameSnapshot : appointment.professional.lastName,
            ...(!professionalIsOtherParty ? { phone: appointment.professional.phone } : {}),
            avatar: appointment.professional.avatar,
            specialty: specialty ? { id: specialty.id, name: specialty.name } : null,
            user: {
                id: appointment.professional.user.id,
                ...(!professionalIsOtherParty ? { email: appointment.professional.user.email } : {}),
            },
        },
        client,
    };
}
