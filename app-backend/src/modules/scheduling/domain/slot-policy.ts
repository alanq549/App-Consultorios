/// ARCHIVO: src/modules/scheduling/domain/slot-policy.ts
/// Política pura de slots de disponibilidad (Fase 6, Misión 4 — D0-4/D0-7/D0-8).
///
/// Scheduling es dueño de la política de slots (D0-4): este módulo concentra la semántica observable
/// de la proyección de disponibilidad, de manera que el cálculo y su revalidación en la reserva
/// compartan la misma convención temporal. Es una función pura: no conoce Prisma, HTTP ni la zona
/// del proceso; recibe los resolutores de instantes/locales por inyección.
///
/// La decisión se toma sobre **instantes reales**, nunca sobre minutos locales: cada inicio
/// candidato se resuelve a su instante UTC (`resolveInstant`) y su fin es `inicio + duración` como
/// tiempo transcurrido. El intervalo real completo debe quedar dentro de los límites REALES del
/// bloque y no solaparse con ninguna cita por sus instantes.
///
/// Política aprobada (D0-7): incremento de 15 min desde el inicio del bloque, buffers 0, sin máximo
/// de anticipación, todos los estados distintos de `CANCELLED` ocupan y duración completa (sin
/// slots parciales).

import { SLOT_MINUTES } from "./schedule-block";

const MINUTES_PER_HOUR = 60;

/// Bloque de agenda del día (minutos locales).
export interface SlotBlock {
  startMin: number;
  endMin: number;
}

/// Cita ocupante con su intervalo de instantes autoritativos (`startsAt`/`endsAt`).
export interface OccupiedInterval {
  startsAt: Date;
  endsAt: Date;
}

/// Slot ofrecido: inicio y fin como minutos locales del día en la zona del profesional. Cuando el
/// fin cruza una transición DST, `endMin` es el minuto local **real** del fin.
export interface AvailabilitySlot {
  startMin: number;
  endMin: number;
}

/// `true` si `startMin` es un inicio de slot válido del bloque, es decir, alcanzable desde el
/// inicio del bloque en pasos de `SLOT_MINUTES` (D0-7). La alineación se ancla al **inicio del
/// bloque** —no a la medianoche— para compartir exactamente la convención de
/// `generateAvailabilitySlots`: la reserva revalida con esta misma función que el inicio solicitado
/// es uno de los que la disponibilidad habría ofrecido.
export function isBlockAlignedStart(
  blockStartMin: number,
  startMin: number,
): boolean {
  return (startMin - blockStartMin) % SLOT_MINUTES === 0;
}

/**
 * Genera slots disponibles para un día específico.
 *
 * @param resolveInstant Resuelve el instante UTC de un minuto local del día en la zona del
 *   profesional. Devuelve `null` cuando el minuto local no tiene un instante único (transición
 *   DST, D0-8), en cuyo caso ni ese inicio ni ese límite de bloque se ofrecen.
 * @param localMinuteOf Minutos locales del día de un instante en la zona del profesional. Se usa
 *   para reportar el fin real del slot cuando la duración cruza una transición DST.
 */
export function generateAvailabilitySlots(params: {
  schedules: SlotBlock[]; // horarios del profesional para ese día (minutos locales)
  appointments: OccupiedInterval[]; // citas ya existentes (no canceladas), con instantes reales
  serviceDuration: number; // duración del servicio
  resolveInstant: (minuteOfDay: number) => Date | null;
  localMinuteOf: (instant: Date) => number;
}): AvailabilitySlot[] {
  const { schedules, appointments, serviceDuration, resolveInstant, localMinuteOf } =
    params;

  const slots: AvailabilitySlot[] = [];
  const durationMs = serviceDuration * MINUTES_PER_HOUR * 1000;

  for (const schedule of schedules) {
    const blockStart = resolveInstant(schedule.startMin);
    const blockEnd = resolveInstant(schedule.endMin);

    /// D0-8: si un límite del bloque no es representable de forma única (DST), se cierra el bloque
    /// ese día.
    if (!blockStart || !blockEnd) continue;

    /// P2: se itera TODO inicio candidato dentro del bloque (paso de 15 min) y es la comprobación
    /// de límites REALES la que decide si cabe. La cota previa `cursor + duración <= endMin`
    /// comparaba minutos de pared y descartaba slots válidos cuando la duración cruzaba el retroceso
    /// DST (un día de 25 h): p. ej. bloque 00:30–02:00 con servicio de 120 min en `America/New_York`
    /// el 1 de noviembre produce un intervalo real 04:30Z–06:30Z que sí cabe en 04:30Z–07:00Z.
    let cursor = schedule.startMin;

    while (cursor < schedule.endMin) {
      const startInstant = resolveInstant(cursor);

      if (startInstant) {
        const endInstant = new Date(startInstant.getTime() + durationMs);

        /// D0-8: el intervalo real completo debe quedar dentro de los límites reales del bloque.
        const withinBlock =
          startInstant.getTime() >= blockStart.getTime() &&
          endInstant.getTime() <= blockEnd.getTime();

        /// P1: el solapamiento se decide por instantes reales, no por minutos locales.
        const overlaps = appointments.some(
          (appt) =>
            appt.startsAt.getTime() < endInstant.getTime() &&
            appt.endsAt.getTime() > startInstant.getTime(),
        );

        if (withinBlock && !overlaps) {
          slots.push({ startMin: cursor, endMin: localMinuteOf(endInstant) });
        }
      }

      cursor += SLOT_MINUTES;
    }
  }

  return slots;
}
