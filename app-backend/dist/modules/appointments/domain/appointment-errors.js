"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.InvalidRetentionJobStateError = exports.RetentionHoldNotFoundError = exports.ClientProfileNotFoundError = exports.BookingTargetNotFoundError = exports.IncompleteTemporalityPreventsAnonymizationError = exports.ActiveAppointmentPreventsAnonymizationError = exports.ActiveHoldPreventsAnonymizationError = exports.UnauthorizedRetentionActionError = exports.RateLimiterUnavailableError = exports.RateLimitExceededError = exports.IdempotencyProcessingConflictError = exports.IdempotencyPayloadConflictError = exports.InvalidIdempotencyKeyError = exports.IdempotencyKeyRequiredError = exports.ParticipantRequiredError = exports.AmbiguousParticipantError = exports.InvalidAppointmentParticipantError = void 0;
const AppError_1 = require("../../../src/shared/errors/AppError");
class InvalidAppointmentParticipantError extends AppError_1.AppError {
    constructor(message = "El participante de la cita es inválido.") {
        super(message, 400);
        this.name = "InvalidAppointmentParticipantError";
    }
}
exports.InvalidAppointmentParticipantError = InvalidAppointmentParticipantError;
class AmbiguousParticipantError extends AppError_1.AppError {
    constructor(message = "Una cita no puede tener clientProfileId y guestId simultáneamente (regla XOR).") {
        super(message, 400);
        this.name = "AmbiguousParticipantError";
    }
}
exports.AmbiguousParticipantError = AmbiguousParticipantError;
class ParticipantRequiredError extends AppError_1.AppError {
    constructor(message = "Una cita debe tener exactamente un participante: clientProfileId o guestId.") {
        super(message, 400);
        this.name = "ParticipantRequiredError";
    }
}
exports.ParticipantRequiredError = ParticipantRequiredError;
class IdempotencyKeyRequiredError extends AppError_1.AppError {
    constructor(message = "El encabezado Idempotency-Key es obligatorio para reservas de invitados.") {
        super(message, 400);
        this.name = "IdempotencyKeyRequiredError";
    }
}
exports.IdempotencyKeyRequiredError = IdempotencyKeyRequiredError;
class InvalidIdempotencyKeyError extends AppError_1.AppError {
    constructor(message = "Idempotency-Key inválida: debe ser un token base64url sin padding de 32 bytes (43 caracteres).") {
        super(message, 400);
        this.name = "InvalidIdempotencyKeyError";
    }
}
exports.InvalidIdempotencyKeyError = InvalidIdempotencyKeyError;
class IdempotencyPayloadConflictError extends AppError_1.AppError {
    constructor(message = "Conflicto de clave de idempotencia: el payload no coincide con la operación previa.") {
        super(message, 409);
        this.name = "IdempotencyPayloadConflictError";
    }
}
exports.IdempotencyPayloadConflictError = IdempotencyPayloadConflictError;
class IdempotencyProcessingConflictError extends AppError_1.AppError {
    constructor(message = "La operación con esta clave de idempotencia ya se encuentra en procesamiento.") {
        super(message, 409);
        this.name = "IdempotencyProcessingConflictError";
    }
}
exports.IdempotencyProcessingConflictError = IdempotencyProcessingConflictError;
class RateLimitExceededError extends AppError_1.AppError {
    constructor(retryAfterSeconds, message = "Límite de solicitudes superado. Intente más tarde.") {
        super(message, 429);
        this.name = "RateLimitExceededError";
        this.retryAfterSeconds = Math.max(1, Math.ceil(retryAfterSeconds));
    }
}
exports.RateLimitExceededError = RateLimitExceededError;
class RateLimiterUnavailableError extends AppError_1.AppError {
    constructor(message = "El limitador de tasa distribuido no está disponible (fallo cerrado).") {
        super(message, 503);
        this.name = "RateLimiterUnavailableError";
    }
}
exports.RateLimiterUnavailableError = RateLimiterUnavailableError;
class UnauthorizedRetentionActionError extends AppError_1.AppError {
    constructor(action) {
        super(`No autorizado para ejecutar la acción de retención: ${action}. Se requiere capability explícita de plataforma.`, 403);
        this.name = "UnauthorizedRetentionActionError";
    }
}
exports.UnauthorizedRetentionActionError = UnauthorizedRetentionActionError;
class ActiveHoldPreventsAnonymizationError extends AppError_1.AppError {
    constructor(message = "Existe una retención legal (Legal Hold) activa que impide anonimizar los datos del invitado.") {
        super(message, 409);
        this.name = "ActiveHoldPreventsAnonymizationError";
    }
}
exports.ActiveHoldPreventsAnonymizationError = ActiveHoldPreventsAnonymizationError;
class ActiveAppointmentPreventsAnonymizationError extends AppError_1.AppError {
    constructor(message = "El invitado tiene citas activas o futuras que impiden anonimizar sus datos.") {
        super(message, 409);
        this.name = "ActiveAppointmentPreventsAnonymizationError";
    }
}
exports.ActiveAppointmentPreventsAnonymizationError = ActiveAppointmentPreventsAnonymizationError;
class IncompleteTemporalityPreventsAnonymizationError extends AppError_1.AppError {
    constructor(message = "El invitado tiene citas legacy con temporalidad incompleta que impiden calcular la retención de forma segura.") {
        super(message, 409);
        this.name = "IncompleteTemporalityPreventsAnonymizationError";
    }
}
exports.IncompleteTemporalityPreventsAnonymizationError = IncompleteTemporalityPreventsAnonymizationError;
class BookingTargetNotFoundError extends AppError_1.AppError {
    constructor(message = "No se encontró el profesional o servicio solicitado.") {
        super(message, 404);
        this.name = "BookingTargetNotFoundError";
    }
}
exports.BookingTargetNotFoundError = BookingTargetNotFoundError;
class ClientProfileNotFoundError extends AppError_1.AppError {
    constructor(message = "Perfil de cliente no encontrado para el usuario autenticado.") {
        super(message, 404);
        this.name = "ClientProfileNotFoundError";
    }
}
exports.ClientProfileNotFoundError = ClientProfileNotFoundError;
class RetentionHoldNotFoundError extends AppError_1.AppError {
    constructor(message = "Retención legal no encontrada o ya liberada para este invitado.") {
        super(message, 404);
        this.name = "RetentionHoldNotFoundError";
    }
}
exports.RetentionHoldNotFoundError = RetentionHoldNotFoundError;
class InvalidRetentionJobStateError extends AppError_1.AppError {
    constructor(currentState) {
        super(`Solo se pueden reactivar jobs de retención en estado FAILED. Estado actual: ${currentState}.`, 409);
        this.name = "InvalidRetentionJobStateError";
    }
}
exports.InvalidRetentionJobStateError = InvalidRetentionJobStateError;
