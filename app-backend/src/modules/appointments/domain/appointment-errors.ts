import { AppError } from "@/shared/errors/AppError";

export class InvalidAppointmentParticipantError extends AppError {
  constructor(message = "El participante de la cita es inválido.") {
    super(message, 400);
    this.name = "InvalidAppointmentParticipantError";
  }
}

export class AmbiguousParticipantError extends AppError {
  constructor(message = "Una cita no puede tener clientProfileId y guestId simultáneamente (regla XOR).") {
    super(message, 400);
    this.name = "AmbiguousParticipantError";
  }
}

export class ParticipantRequiredError extends AppError {
  constructor(message = "Una cita debe tener exactamente un participante: clientProfileId o guestId.") {
    super(message, 400);
    this.name = "ParticipantRequiredError";
  }
}

export class IdempotencyKeyRequiredError extends AppError {
  constructor(message = "El encabezado Idempotency-Key es obligatorio para reservas de invitados.") {
    super(message, 400);
    this.name = "IdempotencyKeyRequiredError";
  }
}

export class InvalidIdempotencyKeyError extends AppError {
  constructor(message = "Idempotency-Key inválida: debe ser un token base64url sin padding de 32 bytes (43 caracteres).") {
    super(message, 400);
    this.name = "InvalidIdempotencyKeyError";
  }
}

export class IdempotencyPayloadConflictError extends AppError {
  constructor(message = "Conflicto de clave de idempotencia: el payload no coincide con la operación previa.") {
    super(message, 409);
    this.name = "IdempotencyPayloadConflictError";
  }
}

export class IdempotencyProcessingConflictError extends AppError {
  constructor(message = "La operación con esta clave de idempotencia ya se encuentra en procesamiento.") {
    super(message, 409);
    this.name = "IdempotencyProcessingConflictError";
  }
}

export class RateLimitExceededError extends AppError {
  readonly retryAfterSeconds: number;

  constructor(retryAfterSeconds: number, message = "Límite de solicitudes superado. Intente más tarde.") {
    super(message, 429);
    this.name = "RateLimitExceededError";
    this.retryAfterSeconds = Math.max(1, Math.ceil(retryAfterSeconds));
  }
}

export class RateLimiterUnavailableError extends AppError {
  constructor(message = "El limitador de tasa distribuido no está disponible (fallo cerrado).") {
    super(message, 503);
    this.name = "RateLimiterUnavailableError";
  }
}

export class UnauthorizedRetentionActionError extends AppError {
  constructor(action: string) {
    super(`No autorizado para ejecutar la acción de retención: ${action}. Se requiere capability explícita de plataforma.`, 403);
    this.name = "UnauthorizedRetentionActionError";
  }
}

export class ActiveHoldPreventsAnonymizationError extends AppError {
  constructor(message = "Existe una retención legal (Legal Hold) activa que impide anonimizar los datos del invitado.") {
    super(message, 409);
    this.name = "ActiveHoldPreventsAnonymizationError";
  }
}

export class ActiveAppointmentPreventsAnonymizationError extends AppError {
  constructor(message = "El invitado tiene citas activas o futuras que impiden anonimizar sus datos.") {
    super(message, 409);
    this.name = "ActiveAppointmentPreventsAnonymizationError";
  }
}

export class IncompleteTemporalityPreventsAnonymizationError extends AppError {
  constructor(message = "El invitado tiene citas legacy con temporalidad incompleta que impiden calcular la retención de forma segura.") {
    super(message, 409);
    this.name = "IncompleteTemporalityPreventsAnonymizationError";
  }
}

export class BookingTargetNotFoundError extends AppError {
  constructor(message = "No se encontró el profesional o servicio solicitado.") {
    super(message, 404);
    this.name = "BookingTargetNotFoundError";
  }
}

export class ClientProfileNotFoundError extends AppError {
  constructor(message = "Perfil de cliente no encontrado para el usuario autenticado.") {
    super(message, 404);
    this.name = "ClientProfileNotFoundError";
  }
}

export class RetentionHoldNotFoundError extends AppError {
  constructor(message = "Retención legal no encontrada o ya liberada para este invitado.") {
    super(message, 404);
    this.name = "RetentionHoldNotFoundError";
  }
}

export class InvalidRetentionJobStateError extends AppError {
  constructor(currentState: string) {
    super(`Solo se pueden reactivar jobs de retención en estado FAILED. Estado actual: ${currentState}.`, 409);
    this.name = "InvalidRetentionJobStateError";
  }
}

