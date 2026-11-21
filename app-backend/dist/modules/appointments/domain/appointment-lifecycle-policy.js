"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PaymentTransitionRejectedError = exports.APPOINTMENT_PAYMENT_AUDIT_READ = exports.AppointmentTransitionRejectedError = exports.APPOINTMENT_CANCELLATION_CUTOFF_MS = void 0;
exports.assertAppointmentLifecycleTransition = assertAppointmentLifecycleTransition;
exports.canReadAppointmentPaymentAudit = canReadAppointmentPaymentAudit;
exports.assertPaymentTransition = assertPaymentTransition;
exports.APPOINTMENT_CANCELLATION_CUTOFF_MS = 24 * 60 * 60 * 1000;
class AppointmentTransitionRejectedError extends Error {
    constructor(message, code) {
        super(message);
        this.code = code;
        this.name = "AppointmentTransitionRejectedError";
    }
}
exports.AppointmentTransitionRejectedError = AppointmentTransitionRejectedError;
/** Pure transition policy shared by HTTP commands and the lifecycle worker. */
function assertAppointmentLifecycleTransition(input) {
    const { from, to, actor, now, startsAt, endsAt } = input;
    if (!Number.isFinite(now.getTime())) {
        throw new AppointmentTransitionRejectedError("El instante de decisión no es válido.", "TEMPORALITY");
    }
    if (to === "CONFIRMED") {
        if (from !== "PENDING")
            rejectTransition(from, to);
        if (actor !== "PROFESSIONAL_OWNER")
            rejectActor();
        if (!startsAt || !Number.isFinite(startsAt.getTime()))
            rejectTemporality();
        if (now.getTime() >= startsAt.getTime()) {
            throw new AppointmentTransitionRejectedError("No se puede confirmar una cita que ya inició.", "CUTOFF");
        }
        return;
    }
    if (to === "CANCELLED") {
        if (from !== "PENDING" && from !== "CONFIRMED")
            rejectTransition(from, to);
        if (actor === "SYSTEM") {
            if (from !== "PENDING")
                rejectTransition(from, to);
            if (!startsAt || !Number.isFinite(startsAt.getTime()))
                rejectTemporality();
            if (startsAt.getTime() > now.getTime()) {
                throw new AppointmentTransitionRejectedError("El worker solo cancela citas pendientes que ya iniciaron.", "CUTOFF");
            }
            return;
        }
        if (actor !== "CLIENT_PARTICIPANT" && actor !== "PROFESSIONAL_OWNER")
            rejectActor();
        if (!startsAt || !Number.isFinite(startsAt.getTime()))
            rejectTemporality();
        if (startsAt.getTime() - now.getTime() < exports.APPOINTMENT_CANCELLATION_CUTOFF_MS) {
            throw new AppointmentTransitionRejectedError("La cancelación requiere al menos 24 horas de anticipación.", "CUTOFF");
        }
        return;
    }
    if (to === "COMPLETED") {
        if (from !== "CONFIRMED")
            rejectTransition(from, to);
        if (actor !== "SYSTEM")
            rejectActor();
        if (!endsAt || !Number.isFinite(endsAt.getTime()))
            rejectTemporality();
        if (endsAt.getTime() > now.getTime()) {
            throw new AppointmentTransitionRejectedError("El worker solo completa citas cuyo fin ya pasó.", "CUTOFF");
        }
        return;
    }
    rejectTransition(from, to);
}
exports.APPOINTMENT_PAYMENT_AUDIT_READ = "APPOINTMENT_PAYMENT_AUDIT_READ";
function canReadAppointmentPaymentAudit(input) {
    return input.actorUserId === input.professionalOwnerUserId || input.capabilityUserIds.includes(input.actorUserId);
}
class PaymentTransitionRejectedError extends Error {
    constructor(message) {
        super(message);
        this.name = "PaymentTransitionRejectedError";
    }
}
exports.PaymentTransitionRejectedError = PaymentTransitionRejectedError;
function assertPaymentTransition(input) {
    if (input.actor !== "PROFESSIONAL_OWNER") {
        throw new PaymentTransitionRejectedError("Solo el profesional titular puede registrar cambios de pago.");
    }
    const expectedReason = {
        "PENDING->CONFIRMED": "MANUAL_PAYMENT_RECEIVED",
        "PENDING->FAILED": "PAYMENT_ATTEMPT_FAILED",
        "FAILED->CONFIRMED": "LATE_PAYMENT_RECEIVED",
    };
    const transition = `${input.from}->${input.to}`;
    if (expectedReason[transition] !== input.reasonCode) {
        throw new PaymentTransitionRejectedError("La transición de pago o su reasonCode no está permitida.");
    }
}
function rejectTransition(from, to) {
    throw new AppointmentTransitionRejectedError(`Transición de cita no permitida: ${from} → ${to}.`, "TRANSITION");
}
function rejectActor() {
    throw new AppointmentTransitionRejectedError("El actor no está autorizado para esta transición.", "ACTOR");
}
function rejectTemporality() {
    throw new AppointmentTransitionRejectedError("La cita no tiene temporalidad autoritativa suficiente.", "TEMPORALITY");
}
