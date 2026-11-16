/// ARCHIVO: src/modules/scheduling/http/schedule-error-mapper.ts
/// Mapeador de errores de dominio de Scheduling a AppError HTTP (Fase 6, Misión 3).

import { AppError } from "@/shared/errors/AppError";
import {
  ScheduleDomainError,
  ScheduleNotFoundError,
  ScheduleOwnerNotFoundError,
  ScheduleOverlapError,
  ScheduleCoverageError,
  InvalidScheduleRangeError,
  AvailabilityTimeZoneUnavailableError,
  AvailabilityUnresolvedAppointmentError,
} from "../domain/scheduling-errors";

export function mapScheduleErrorToHttp(error: unknown): Error {
  /// Horario inexistente o de otro profesional: 404 uniforme, sin revelar la existencia del bloque.
  if (error instanceof ScheduleNotFoundError) {
    return new AppError(error.message, 404);
  }

  if (error instanceof ScheduleOwnerNotFoundError) {
    return new AppError(error.message, 404);
  }

  if (error instanceof ScheduleOverlapError) {
    return new AppError(error.message, 409);
  }

  /// El cambio dejaría citas activas sin cobertura (o son irresolubles): conflicto de estado.
  if (error instanceof ScheduleCoverageError) {
    return new AppError(error.message, 409);
  }

  /// No hay disponibilidad calculable: zona sin configurar o citas irresolubles (fail-closed).
  if (
    error instanceof AvailabilityTimeZoneUnavailableError ||
    error instanceof AvailabilityUnresolvedAppointmentError
  ) {
    return new AppError(error.message, 409);
  }

  if (error instanceof InvalidScheduleRangeError) {
    return new AppError(error.message, 400);
  }

  if (error instanceof ScheduleDomainError) {
    return new AppError(error.message, 400);
  }

  return error instanceof Error ? error : new Error(String(error));
}
