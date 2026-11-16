/// ARCHIVO: src/modules/scheduling/domain/schedule-policy.ts
/// Política pura de bloques y cobertura de agenda (Fase 6, Misión 3 — D0-6/D0-7/D0-8).
///
/// Concentra la semántica observable de la agenda para que Create/Update/Deactivate la compartan:
/// validación del rango, solapamiento entre bloques y cobertura de citas activas por los bloques
/// resultantes. Opera sobre instantes reales (D0-8), no sobre minutos de pared, y es independiente
/// de la zona del proceso.

import {
  MINUTES_PER_DAY,
  SLOT_MINUTES,
  ISO_DAY_MAX,
  ISO_DAY_MIN,
} from "./schedule-block";
import {
  InvalidScheduleRangeError,
} from "./scheduling-errors";
import { tryAppointmentInstants } from "@/shared/time/appointment-datetime";
import {
  civilDateInTimeZone,
  toIsoWeekday,
  tryResolveZonedInstant,
} from "@/shared/time/zoned-datetime";

/// Ventana de un bloque: día ISO `1=lunes … 7=domingo` (D0-2) y minutos locales del día.
export interface BlockWindow {
  dayOfWeek: number;
  startMin: number;
  endMin: number;
}

/// Valida que el día sea un entero en la convención ISO `1–7` (D0-2).
///
/// @throws InvalidScheduleRangeError.
export function assertValidIsoWeekday(dayOfWeek: number): void {
  if (
    !Number.isInteger(dayOfWeek) ||
    dayOfWeek < ISO_DAY_MIN ||
    dayOfWeek > ISO_DAY_MAX
  ) {
    throw new InvalidScheduleRangeError(
      "El día de la semana debe ser un entero entre 1 (lunes) y 7 (domingo).",
    );
  }
}

/// Valida el rango de un bloque (D0-7): `0 ≤ startMin < endMin ≤ 1440`, enteros y múltiplos de 15.
///
/// `endMin` puede ser `1440` (fin del día); `startMin` debe ser estrictamente menor.
///
/// @throws InvalidScheduleRangeError.
export function assertValidBlockRange(startMin: number, endMin: number): void {
  if (!Number.isInteger(startMin) || !Number.isInteger(endMin)) {
    throw new InvalidScheduleRangeError(
      "Los límites del horario deben ser minutos enteros del día.",
    );
  }

  if (startMin < 0 || startMin >= MINUTES_PER_DAY) {
    throw new InvalidScheduleRangeError(
      "El inicio debe estar entre 0 y 1439 minutos.",
    );
  }

  if (endMin <= startMin || endMin > MINUTES_PER_DAY) {
    throw new InvalidScheduleRangeError(
      "El fin debe ser mayor que el inicio y no superar 1440 minutos.",
    );
  }

  if (startMin % SLOT_MINUTES !== 0 || endMin % SLOT_MINUTES !== 0) {
    throw new InvalidScheduleRangeError(
      "Los límites del horario deben ser múltiplos de 15 minutos.",
    );
  }
}

/// `true` si `[startMin, endMin)` se solapa con algún bloque del mismo día.
///
/// Los intervalos son semiabiertos: bloques adyacentes (`540–600` y `600–660`) **no** se solapan, en
/// línea con D0-5 (adyacentes válidos) y con la validación legacy.
export function overlapsAnyBlock(
  blocks: readonly BlockWindow[],
  dayOfWeek: number,
  startMin: number,
  endMin: number,
): boolean {
  return blocks.some(
    (block) =>
      block.dayOfWeek === dayOfWeek &&
      startMin < block.endMin &&
      endMin > block.startMin,
  );
}

/// Intervalo autoritativo de una cita junto con la zona en que se reservó (snapshot, D0-1).
export interface AppointmentInterval {
  startsAt: Date;
  endsAt: Date;
  /// La cobertura se decide en la zona snapshot de la cita, no en la zona actual del profesional.
  timeZone: string;
}

/// Proyección mínima de una cita activa tal como la entrega el puerto de lectura de impacto.
export interface ActiveAppointmentSnapshot {
  date: Date;
  startMin: number;
  endMin: number;
  startsAt: Date | null;
  endsAt: Date | null;
  /// Zona snapshot de la reserva (D0-1); `null` en filas no reconciliadas.
  timeZone: string | null;
}

/// Resuelve el intervalo autoritativo de una cita activa, o `null` si no puede datarse (fail-closed).
///
/// - Con `startsAt`/`endsAt` persistidos usa esos instantes y la zona snapshot; si falta la zona
///   (instantes sin zona) la cita no es ubicable y se trata como no resoluble.
/// - Sin instantes, admite el mapping legacy de D0-1 (fecha civil canónica + minutos como UTC) y la
///   zona efectiva es `UTC`.
/// - Una fila con instantes mixtos o fecha no canónica devuelve `null` (P2): no se reinterpreta.
export function resolveCoverageInterval(
  snapshot: ActiveAppointmentSnapshot,
): AppointmentInterval | null {
  const instants = tryAppointmentInstants(snapshot);
  if (!instants) return null;

  const usesLegacyMapping = snapshot.startsAt == null && snapshot.endsAt == null;
  const timeZone = usesLegacyMapping ? "UTC" : snapshot.timeZone;

  if (!timeZone) return null;

  return { startsAt: instants.startsAt, endsAt: instants.endsAt, timeZone };
}

/// `true` si la cita queda íntegramente dentro de algún bloque activo resultante de su **día local**
/// en la zona snapshot.
///
/// El día lógico y los límites del bloque se resuelven en la zona de la cita; la comparación se hace
/// sobre instantes reales (D0-8). Si un límite del bloque no es representable de forma única ese día
/// por una transición DST, el bloque se considera cerrado y no cubre la cita.
export function isAppointmentCovered(
  appointment: AppointmentInterval,
  blocks: readonly BlockWindow[],
): boolean {
  const civil = civilDateInTimeZone(appointment.startsAt, appointment.timeZone);
  const dayOfWeek = toIsoWeekday(civil);

  return blocks.some((block) => {
    if (block.dayOfWeek !== dayOfWeek) return false;

    const blockStart = tryResolveZonedInstant(
      civil,
      block.startMin,
      appointment.timeZone,
    );
    const blockEnd = tryResolveZonedInstant(
      civil,
      block.endMin,
      appointment.timeZone,
    );

    if (!blockStart || !blockEnd) return false;

    return appointment.startsAt >= blockStart && appointment.endsAt <= blockEnd;
  });
}
