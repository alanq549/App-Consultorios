"use strict";
/// ARCHIVO: src/modules/scheduling/domain/scheduling-errors.ts
/// Errores de dominio del contexto Scheduling (Fase 6). No conocen HTTP: el mapeo a códigos de
/// estado vive en `http/schedule-error-mapper.ts`.
Object.defineProperty(exports, "__esModule", { value: true });
exports.AvailabilityUnresolvedAppointmentError = exports.AvailabilityTimeZoneUnavailableError = exports.ScheduleOwnerNotFoundError = exports.ScheduleCoverageError = exports.ScheduleNotFoundError = exports.ScheduleOverlapError = exports.InvalidScheduleRangeError = exports.ScheduleDomainError = void 0;
/// Base de los errores de gestión de horarios.
class ScheduleDomainError extends Error {
    constructor(message) {
        super(message);
        this.name = new.target.name;
    }
}
exports.ScheduleDomainError = ScheduleDomainError;
/// El rango horario no cumple las reglas de dominio: inicio < fin, dentro del día y múltiplos de 15
/// (D0-2/D0-7).
class InvalidScheduleRangeError extends ScheduleDomainError {
    constructor(message = "El rango horario no es válido: revise inicio, fin y que ambos sean múltiplos de 15 minutos.") {
        super(message);
    }
}
exports.InvalidScheduleRangeError = InvalidScheduleRangeError;
/// El bloque se solapa con otro bloque activo del mismo día del mismo profesional.
class ScheduleOverlapError extends ScheduleDomainError {
    constructor(message = "El horario se solapa con otro bloque activo del mismo día.") {
        super(message);
    }
}
exports.ScheduleOverlapError = ScheduleOverlapError;
/// El bloque no existe o pertenece a otro profesional. Se responde 404 uniforme para no revelar la
/// existencia de horarios ajenos.
class ScheduleNotFoundError extends ScheduleDomainError {
    constructor(message = "Horario no encontrado.") {
        super(message);
    }
}
exports.ScheduleNotFoundError = ScheduleNotFoundError;
/// El cambio dejaría citas activas (`PENDING`/`CONFIRMED`) de hoy o futuras fuera de la agenda
/// resultante, o hay citas activas cuyos instantes no pueden datarse (D0-6).
class ScheduleCoverageError extends ScheduleDomainError {
    constructor(message = "La operación dejaría citas activas fuera de la agenda resultante.") {
        super(message);
    }
}
exports.ScheduleCoverageError = ScheduleCoverageError;
/// El usuario autenticado no corresponde a un perfil profesional existente.
class ScheduleOwnerNotFoundError extends ScheduleDomainError {
    constructor(message = "Perfil profesional no encontrado.") {
        super(message);
    }
}
exports.ScheduleOwnerNotFoundError = ScheduleOwnerNotFoundError;
/// No hay disponibilidad calculable: el profesional aún no ha configurado su zona horaria (D0-1).
/// Sin zona no se ofrece disponibilidad ni se reserva; el `null` de la zona nunca se interpreta como
/// una zona por defecto.
class AvailabilityTimeZoneUnavailableError extends ScheduleDomainError {
    constructor(message = "El profesional aún no ha configurado su zona horaria; no hay disponibilidad.") {
        super(message);
    }
}
exports.AvailabilityTimeZoneUnavailableError = AvailabilityTimeZoneUnavailableError;
/// Hay citas activas cuyos instantes no pueden datarse (mixtos o fecha no canónica) y la proyección
/// no puede decidir ocupación de forma segura. Se falla de forma cerrada (P2) en lugar de anunciar
/// un slot que la reserva rechazaría.
class AvailabilityUnresolvedAppointmentError extends ScheduleDomainError {
    constructor(message = "No hay disponibilidad: existe una cita sin instantes autoritativos que requiere resolución manual.") {
        super(message);
    }
}
exports.AvailabilityUnresolvedAppointmentError = AvailabilityUnresolvedAppointmentError;
