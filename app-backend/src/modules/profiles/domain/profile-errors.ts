/// ARCHIVO: src/modules/profiles/domain/profile-errors.ts
/// Errores de dominio específicos para el módulo de Profiles (Fase 4).

export class ProfileDomainError extends Error {
  constructor(message: string) {
    super(message);
    this.name = this.constructor.name;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class UserProfileNotFoundError extends ProfileDomainError {
  constructor(message = "Usuario no existe") {
    super(message);
  }
}

export class ProfileNotFoundError extends ProfileDomainError {
  constructor(message = "Perfil no existe") {
    super(message);
  }
}

export class ClientProfileNotFoundError extends ProfileNotFoundError {
  constructor(message = "Perfil de cliente no existe") {
    super(message);
  }
}

export class ProfessionalProfileNotFoundError extends ProfileNotFoundError {
  constructor(message = "Perfil profesional no existe") {
    super(message);
  }
}

export class AdminProfileNotFoundError extends ProfileNotFoundError {
  constructor(message = "Perfil admin no existe") {
    super(message);
  }
}

export class UnsupportedRoleError extends ProfileDomainError {
  constructor(message = "Rol no soportado") {
    super(message);
  }
}

export class UnauthorizedProfileAccessError extends ProfileDomainError {
  constructor(message = "No autorizado") {
    super(message);
  }
}

export class InvalidProfileDataError extends ProfileDomainError {
  constructor(message = "No hay campos para actualizar") {
    super(message);
  }
}

export class InvalidProfileStatusTransitionError extends ProfileDomainError {
  constructor(from: string, to: string) {
    super(`Transición inválida de ${from} a ${to}`);
  }
}

export class ProfileMissingSpecialtyError extends ProfileDomainError {
  constructor(
    message = "El perfil no puede aprobarse sin al menos una especialidad aprobada"
  ) {
    super(message);
  }
}

export class CertificateNotFoundError extends ProfileDomainError {
  constructor(message = "Certificado no encontrado") {
    super(message);
  }
}

export class SocialLinkNotFoundError extends ProfileDomainError {
  constructor(message = "Social link no encontrada") {
    super(message);
  }
}

/// El profesional no puede fijar/cambiar su zona horaria mientras tenga citas activas
/// (`PENDING`/`CONFIRMED`) con fin futuro: el cambio reinterpretaría reservas ya creadas (D0-8).
export class ProfessionalTimeZoneLockedError extends ProfileDomainError {
  constructor(
    message = "No puedes cambiar tu zona horaria mientras tengas citas activas. Cancélalas o espera a que concluyan e inténtalo de nuevo."
  ) {
    super(message);
  }
}

/// El identificador de zona horaria recibido no es un IANA válido (D0-9). Nunca se asume la zona
/// del host ni un valor por defecto.
export class InvalidProfessionalTimeZoneError extends ProfileDomainError {
  constructor(
    message = 'Zona horaria inválida. Se espera un identificador IANA existente (ej. "America/Mexico_City").'
  ) {
    super(message);
  }
}

/// El profesional tiene citas activas (`PENDING`/`CONFIRMED`) cuyos instantes no pueden datarse:
/// la fila carece de `startsAt`/`endsAt` y su fecha civil no es canónica, o sus instantes son
/// mixtos. Son exactamente las filas que la migración de Fase 6 dejó pendientes de resolución
/// manual. El cambio de zona se bloquea hasta resolverlas, en coherencia con `appointmentInstants`:
/// el fallback UTC solo es válido sobre filas canónicas (P2).
export class UnresolvedActiveAppointmentsError extends ProfileDomainError {
  constructor(
    message = "No puedes cambiar tu zona horaria: tienes citas activas con datos temporales no reconciliados (fecha o instantes inconsistentes) que requieren resolución manual."
  ) {
    super(message);
  }
}

