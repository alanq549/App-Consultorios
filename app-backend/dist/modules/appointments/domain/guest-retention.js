"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.GUEST_RETENTION_CAPABILITIES = exports.ANONYMIZED_GUEST_NAME = exports.MAX_RETENTION_JOB_ATTEMPTS = exports.calculateGuestEligibility = exports.addUtcMonths = exports.GUEST_RETENTION_MONTHS = void 0;
exports.calculateRetentionBackoff = calculateRetentionBackoff;
exports.evaluateGuestAppointmentsForRetention = evaluateGuestAppointmentsForRetention;
var guest_retention_calculator_1 = require("@/shared/retention/guest-retention-calculator");
Object.defineProperty(exports, "GUEST_RETENTION_MONTHS", { enumerable: true, get: function () { return guest_retention_calculator_1.GUEST_RETENTION_MONTHS; } });
Object.defineProperty(exports, "addUtcMonths", { enumerable: true, get: function () { return guest_retention_calculator_1.addUtcMonths; } });
Object.defineProperty(exports, "calculateGuestEligibility", { enumerable: true, get: function () { return guest_retention_calculator_1.calculateGuestEligibility; } });
exports.MAX_RETENTION_JOB_ATTEMPTS = 10;
exports.ANONYMIZED_GUEST_NAME = "Invitado Anonimizado";
exports.GUEST_RETENTION_CAPABILITIES = {
    HOLD: "GUEST_RETENTION_HOLD",
    RETRY: "GUEST_RETENTION_RETRY",
};
/**
 * Calcula el próximo intento con retroceso exponencial desde 1 minuto hasta 24 horas.
 * attempt=1 -> 1 min
 * attempt=2 -> 2 min
 * attempt=3 -> 4 min ...
 * Cap en 24 horas (1440 min).
 */
function calculateRetentionBackoff(attempt, now = new Date()) {
    const cappedAttempt = Math.max(1, Math.min(attempt, exports.MAX_RETENTION_JOB_ATTEMPTS));
    const delayMinutes = Math.min(Math.pow(2, cappedAttempt - 1), 24 * 60);
    return new Date(now.getTime() + delayMinutes * 60 * 1000);
}
/**
 * Verifica si las citas de un invitado permiten o bloquean la anonimización.
 */
function evaluateGuestAppointmentsForRetention(appointments, now = new Date()) {
    if (appointments.length === 0) {
        return { canAnonymize: true };
    }
    for (const app of appointments) {
        if (app.endsAt === null) {
            return {
                canAnonymize: false,
                hasIncompleteTemporality: true,
                reason: `La cita legacy ${app.id} tiene temporalidad incompleta (endsAt nulo).`,
            };
        }
        if (app.status === "PENDING" || app.status === "CONFIRMED") {
            return {
                canAnonymize: false,
                hasActiveAppointment: true,
                reason: `La cita ${app.id} está activa en estado ${app.status}.`,
            };
        }
        if (app.endsAt > now) {
            return {
                canAnonymize: false,
                hasActiveAppointment: true,
                reason: `La cita ${app.id} finaliza en el futuro (${app.endsAt.toISOString()}).`,
            };
        }
    }
    return { canAnonymize: true };
}
