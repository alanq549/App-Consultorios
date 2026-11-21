"use strict";
/// ARCHIVO: src/modules/profiles/domain/profile-errors.ts
/// Errores de dominio específicos para el módulo de Profiles (Fase 4).
Object.defineProperty(exports, "__esModule", { value: true });
exports.UnresolvedActiveAppointmentsError = exports.InvalidProfessionalTimeZoneError = exports.ProfessionalTimeZoneLockedError = exports.SocialLinkNotFoundError = exports.CertificateNotFoundError = exports.ProfileMissingSpecialtyError = exports.InvalidProfileStatusTransitionError = exports.InvalidProfileDataError = exports.UnauthorizedProfileAccessError = exports.UnsupportedRoleError = exports.AdminProfileNotFoundError = exports.ProfessionalProfileNotFoundError = exports.ClientProfileNotFoundError = exports.ProfileNotFoundError = exports.UserProfileNotFoundError = exports.ProfileDomainError = void 0;
class ProfileDomainError extends Error {
    constructor(message) {
        super(message);
        this.name = this.constructor.name;
        Object.setPrototypeOf(this, new.target.prototype);
    }
}
exports.ProfileDomainError = ProfileDomainError;
class UserProfileNotFoundError extends ProfileDomainError {
    constructor(message = "Usuario no existe") {
        super(message);
    }
}
exports.UserProfileNotFoundError = UserProfileNotFoundError;
class ProfileNotFoundError extends ProfileDomainError {
    constructor(message = "Perfil no existe") {
        super(message);
    }
}
exports.ProfileNotFoundError = ProfileNotFoundError;
class ClientProfileNotFoundError extends ProfileNotFoundError {
    constructor(message = "Perfil de cliente no existe") {
        super(message);
    }
}
exports.ClientProfileNotFoundError = ClientProfileNotFoundError;
class ProfessionalProfileNotFoundError extends ProfileNotFoundError {
    constructor(message = "Perfil profesional no existe") {
        super(message);
    }
}
exports.ProfessionalProfileNotFoundError = ProfessionalProfileNotFoundError;
class AdminProfileNotFoundError extends ProfileNotFoundError {
    constructor(message = "Perfil admin no existe") {
        super(message);
    }
}
exports.AdminProfileNotFoundError = AdminProfileNotFoundError;
class UnsupportedRoleError extends ProfileDomainError {
    constructor(message = "Rol no soportado") {
        super(message);
    }
}
exports.UnsupportedRoleError = UnsupportedRoleError;
class UnauthorizedProfileAccessError extends ProfileDomainError {
    constructor(message = "No autorizado") {
        super(message);
    }
}
exports.UnauthorizedProfileAccessError = UnauthorizedProfileAccessError;
class InvalidProfileDataError extends ProfileDomainError {
    constructor(message = "No hay campos para actualizar") {
        super(message);
    }
}
exports.InvalidProfileDataError = InvalidProfileDataError;
class InvalidProfileStatusTransitionError extends ProfileDomainError {
    constructor(from, to) {
        super(`Transición inválida de ${from} a ${to}`);
    }
}
exports.InvalidProfileStatusTransitionError = InvalidProfileStatusTransitionError;
class ProfileMissingSpecialtyError extends ProfileDomainError {
    constructor(message = "El perfil no puede aprobarse sin al menos una especialidad aprobada") {
        super(message);
    }
}
exports.ProfileMissingSpecialtyError = ProfileMissingSpecialtyError;
class CertificateNotFoundError extends ProfileDomainError {
    constructor(message = "Certificado no encontrado") {
        super(message);
    }
}
exports.CertificateNotFoundError = CertificateNotFoundError;
class SocialLinkNotFoundError extends ProfileDomainError {
    constructor(message = "Social link no encontrada") {
        super(message);
    }
}
exports.SocialLinkNotFoundError = SocialLinkNotFoundError;
/// El profesional no puede fijar/cambiar su zona horaria mientras tenga citas activas
/// (`PENDING`/`CONFIRMED`) con fin futuro: el cambio reinterpretaría reservas ya creadas (D0-8).
class ProfessionalTimeZoneLockedError extends ProfileDomainError {
    constructor(message = "No puedes cambiar tu zona horaria mientras tengas citas activas. Cancélalas o espera a que concluyan e inténtalo de nuevo.") {
        super(message);
    }
}
exports.ProfessionalTimeZoneLockedError = ProfessionalTimeZoneLockedError;
/// El identificador de zona horaria recibido no es un IANA válido (D0-9). Nunca se asume la zona
/// del host ni un valor por defecto.
class InvalidProfessionalTimeZoneError extends ProfileDomainError {
    constructor(message = 'Zona horaria inválida. Se espera un identificador IANA existente (ej. "America/Mexico_City").') {
        super(message);
    }
}
exports.InvalidProfessionalTimeZoneError = InvalidProfessionalTimeZoneError;
/// El profesional tiene citas activas (`PENDING`/`CONFIRMED`) cuyos instantes no pueden datarse:
/// la fila carece de `startsAt`/`endsAt` y su fecha civil no es canónica, o sus instantes son
/// mixtos. Son exactamente las filas que la migración de Fase 6 dejó pendientes de resolución
/// manual. El cambio de zona se bloquea hasta resolverlas, en coherencia con `appointmentInstants`:
/// el fallback UTC solo es válido sobre filas canónicas (P2).
class UnresolvedActiveAppointmentsError extends ProfileDomainError {
    constructor(message = "No puedes cambiar tu zona horaria: tienes citas activas con datos temporales no reconciliados (fecha o instantes inconsistentes) que requieren resolución manual.") {
        super(message);
    }
}
exports.UnresolvedActiveAppointmentsError = UnresolvedActiveAppointmentsError;
