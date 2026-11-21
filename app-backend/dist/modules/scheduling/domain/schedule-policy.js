"use strict";
/// ARCHIVO: src/modules/scheduling/domain/schedule-policy.ts
/// Política pura de bloques y cobertura de agenda (Fase 6, Misión 3 — D0-6/D0-7/D0-8).
///
/// Concentra la semántica observable de la agenda para que Create/Update/Deactivate la compartan:
/// validación del rango, solapamiento entre bloques y cobertura de citas activas por los bloques
/// resultantes. Opera sobre instantes reales (D0-8), no sobre minutos de pared, y es independiente
/// de la zona del proceso.
Object.defineProperty(exports, "__esModule", { value: true });
exports.assertValidIsoWeekday = assertValidIsoWeekday;
exports.assertValidBlockRange = assertValidBlockRange;
exports.overlapsAnyBlock = overlapsAnyBlock;
exports.resolveCoverageInterval = resolveCoverageInterval;
exports.isAppointmentCovered = isAppointmentCovered;
const schedule_block_1 = require("./schedule-block");
const scheduling_errors_1 = require("./scheduling-errors");
const appointment_datetime_1 = require("@/shared/time/appointment-datetime");
const zoned_datetime_1 = require("@/shared/time/zoned-datetime");
/// Valida que el día sea un entero en la convención ISO `1–7` (D0-2).
///
/// @throws InvalidScheduleRangeError.
function assertValidIsoWeekday(dayOfWeek) {
    if (!Number.isInteger(dayOfWeek) ||
        dayOfWeek < schedule_block_1.ISO_DAY_MIN ||
        dayOfWeek > schedule_block_1.ISO_DAY_MAX) {
        throw new scheduling_errors_1.InvalidScheduleRangeError("El día de la semana debe ser un entero entre 1 (lunes) y 7 (domingo).");
    }
}
/// Valida el rango de un bloque (D0-7): `0 ≤ startMin < endMin ≤ 1440`, enteros y múltiplos de 15.
///
/// `endMin` puede ser `1440` (fin del día); `startMin` debe ser estrictamente menor.
///
/// @throws InvalidScheduleRangeError.
function assertValidBlockRange(startMin, endMin) {
    if (!Number.isInteger(startMin) || !Number.isInteger(endMin)) {
        throw new scheduling_errors_1.InvalidScheduleRangeError("Los límites del horario deben ser minutos enteros del día.");
    }
    if (startMin < 0 || startMin >= schedule_block_1.MINUTES_PER_DAY) {
        throw new scheduling_errors_1.InvalidScheduleRangeError("El inicio debe estar entre 0 y 1439 minutos.");
    }
    if (endMin <= startMin || endMin > schedule_block_1.MINUTES_PER_DAY) {
        throw new scheduling_errors_1.InvalidScheduleRangeError("El fin debe ser mayor que el inicio y no superar 1440 minutos.");
    }
    if (startMin % schedule_block_1.SLOT_MINUTES !== 0 || endMin % schedule_block_1.SLOT_MINUTES !== 0) {
        throw new scheduling_errors_1.InvalidScheduleRangeError("Los límites del horario deben ser múltiplos de 15 minutos.");
    }
}
/// `true` si `[startMin, endMin)` se solapa con algún bloque del mismo día.
///
/// Los intervalos son semiabiertos: bloques adyacentes (`540–600` y `600–660`) **no** se solapan, en
/// línea con D0-5 (adyacentes válidos) y con la validación legacy.
function overlapsAnyBlock(blocks, dayOfWeek, startMin, endMin) {
    return blocks.some((block) => block.dayOfWeek === dayOfWeek &&
        startMin < block.endMin &&
        endMin > block.startMin);
}
/// Resuelve el intervalo autoritativo de una cita activa, o `null` si no puede datarse (fail-closed).
///
/// - Con `startsAt`/`endsAt` persistidos usa esos instantes y la zona snapshot; si falta la zona
///   (instantes sin zona) la cita no es ubicable y se trata como no resoluble.
/// - Sin instantes, admite el mapping legacy de D0-1 (fecha civil canónica + minutos como UTC) y la
///   zona efectiva es `UTC`.
/// - Una fila con instantes mixtos o fecha no canónica devuelve `null` (P2): no se reinterpreta.
function resolveCoverageInterval(snapshot) {
    const instants = (0, appointment_datetime_1.tryAppointmentInstants)(snapshot);
    if (!instants)
        return null;
    const usesLegacyMapping = snapshot.startsAt == null && snapshot.endsAt == null;
    const timeZone = usesLegacyMapping ? "UTC" : snapshot.timeZone;
    if (!timeZone)
        return null;
    return { startsAt: instants.startsAt, endsAt: instants.endsAt, timeZone };
}
/// `true` si la cita queda íntegramente dentro de algún bloque activo resultante de su **día local**
/// en la zona snapshot.
///
/// El día lógico y los límites del bloque se resuelven en la zona de la cita; la comparación se hace
/// sobre instantes reales (D0-8). Si un límite del bloque no es representable de forma única ese día
/// por una transición DST, el bloque se considera cerrado y no cubre la cita.
function isAppointmentCovered(appointment, blocks) {
    const civil = (0, zoned_datetime_1.civilDateInTimeZone)(appointment.startsAt, appointment.timeZone);
    const dayOfWeek = (0, zoned_datetime_1.toIsoWeekday)(civil);
    return blocks.some((block) => {
        if (block.dayOfWeek !== dayOfWeek)
            return false;
        const blockStart = (0, zoned_datetime_1.tryResolveZonedInstant)(civil, block.startMin, appointment.timeZone);
        const blockEnd = (0, zoned_datetime_1.tryResolveZonedInstant)(civil, block.endMin, appointment.timeZone);
        if (!blockStart || !blockEnd)
            return false;
        return appointment.startsAt >= blockStart && appointment.endsAt <= blockEnd;
    });
}
