/// ARCHIVO: src/modules/scheduling/domain/scheduling-errors.ts
/// Errores de dominio del contexto Scheduling (Fase 6). No conocen HTTP: el mapeo a códigos de
/// estado vive en `http/schedule-error-mapper.ts`.

/// Base de los errores de gestión de horarios.
export class ScheduleDomainError extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

/// El rango horario no cumple las reglas de dominio: inicio < fin, dentro del día y múltiplos de 15
/// (D0-2/D0-7).
export class InvalidScheduleRangeError extends ScheduleDomainError {
  constructor(
    message = "El rango horario no es válido: revise inicio, fin y que ambos sean múltiplos de 15 minutos.",
  ) {
    super(message);
  }
}

/// El bloque se solapa con otro bloque activo del mismo día del mismo profesional.
export class ScheduleOverlapError extends ScheduleDomainError {
  constructor(
    message = "El horario se solapa con otro bloque activo del mismo día.",
  ) {
    super(message);
  }
}

/// El bloque no existe o pertenece a otro profesional. Se responde 404 uniforme para no revelar la
/// existencia de horarios ajenos.
export class ScheduleNotFoundError extends ScheduleDomainError {
  constructor(message = "Horario no encontrado.") {
    super(message);
  }
}

/// El cambio dejaría citas activas (`PENDING`/`CONFIRMED`) de hoy o futuras fuera de la agenda
/// resultante, o hay citas activas cuyos instantes no pueden datarse (D0-6).
export class ScheduleCoverageError extends ScheduleDomainError {
  constructor(
    message = "La operación dejaría citas activas fuera de la agenda resultante.",
  ) {
    super(message);
  }
}

/// El usuario autenticado no corresponde a un perfil profesional existente.
export class ScheduleOwnerNotFoundError extends ScheduleDomainError {
  constructor(message = "Perfil profesional no encontrado.") {
    super(message);
  }
}
