"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.GUEST_RETENTION_CAPABILITIES = exports.ANONYMIZED_GUEST_NAME = exports.MAX_RETENTION_JOB_ATTEMPTS = exports.GUEST_RETENTION_MONTHS = void 0;
exports.addUtcMonths = addUtcMonths;
exports.calculateGuestEligibility = calculateGuestEligibility;
exports.calculateRetentionBackoff = calculateRetentionBackoff;
exports.evaluateGuestAppointmentsForRetention = evaluateGuestAppointmentsForRetention;
exports.GUEST_RETENTION_MONTHS = 24;
exports.MAX_RETENTION_JOB_ATTEMPTS = 10;
exports.ANONYMIZED_GUEST_NAME = "Invitado Anonimizado";
exports.GUEST_RETENTION_CAPABILITIES = {
    HOLD: "GUEST_RETENTION_HOLD",
    RETRY: "GUEST_RETENTION_RETRY",
};
/**
 * Suma meses en UTC con aritmética de calendario explícita evitando el desbordamiento de `setUTCMonth`.
 * Si el día del mes original no existe en el mes destino (ej. 29 feb o día 31), se ajusta al último día del mes destino.
 */
function addUtcMonths(date, months) {
    const year = date.getUTCFullYear();
    const month = date.getUTCMonth();
    const day = date.getUTCDate();
    const hours = date.getUTCHours();
    const minutes = date.getUTCMinutes();
    const seconds = date.getUTCSeconds();
    const ms = date.getUTCMilliseconds();
    const totalMonths = month + months;
    const targetYear = year + Math.floor(totalMonths / 12);
    const targetMonth = ((totalMonths % 12) + 12) % 12;
    // Días máximos en el mes objetivo
    const daysInTargetMonth = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
    const targetDay = Math.min(day, daysInTargetMonth);
    return new Date(Date.UTC(targetYear, targetMonth, targetDay, hours, minutes, seconds, ms));
}
/**
 * Calcula la fecha de elegibilidad para anonimización:
 * exactamente 24 meses después del instante de fin de la cita más reciente con aritmética de calendario estricta.
 */
function calculateGuestEligibility(latestEndsAt) {
    return addUtcMonths(latestEndsAt, exports.GUEST_RETENTION_MONTHS);
}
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
