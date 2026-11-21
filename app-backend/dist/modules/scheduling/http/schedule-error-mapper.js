"use strict";
/// ARCHIVO: src/modules/scheduling/http/schedule-error-mapper.ts
/// Mapeador de errores de dominio de Scheduling a AppError HTTP (Fase 6, Misión 3).
Object.defineProperty(exports, "__esModule", { value: true });
exports.mapScheduleErrorToHttp = mapScheduleErrorToHttp;
const AppError_1 = require("../../../src/shared/errors/AppError");
const scheduling_errors_1 = require("../domain/scheduling-errors");
function mapScheduleErrorToHttp(error) {
    /// Horario inexistente o de otro profesional: 404 uniforme, sin revelar la existencia del bloque.
    if (error instanceof scheduling_errors_1.ScheduleNotFoundError) {
        return new AppError_1.AppError(error.message, 404);
    }
    if (error instanceof scheduling_errors_1.ScheduleOwnerNotFoundError) {
        return new AppError_1.AppError(error.message, 404);
    }
    if (error instanceof scheduling_errors_1.ScheduleOverlapError) {
        return new AppError_1.AppError(error.message, 409);
    }
    /// El cambio dejaría citas activas sin cobertura (o son irresolubles): conflicto de estado.
    if (error instanceof scheduling_errors_1.ScheduleCoverageError) {
        return new AppError_1.AppError(error.message, 409);
    }
    /// No hay disponibilidad calculable: zona sin configurar o citas irresolubles (fail-closed).
    if (error instanceof scheduling_errors_1.AvailabilityTimeZoneUnavailableError ||
        error instanceof scheduling_errors_1.AvailabilityUnresolvedAppointmentError) {
        return new AppError_1.AppError(error.message, 409);
    }
    if (error instanceof scheduling_errors_1.InvalidScheduleRangeError) {
        return new AppError_1.AppError(error.message, 400);
    }
    if (error instanceof scheduling_errors_1.ScheduleDomainError) {
        return new AppError_1.AppError(error.message, 400);
    }
    return error instanceof Error ? error : new Error(String(error));
}
