// src/modules/appointments/availability.util.ts
//
// Cálculo puro de disponibilidad (D0-4/D0-7/D0-8).
//
// La decisión de disponibilidad se toma sobre **instantes reales**, nunca sobre minutos locales:
// cada inicio candidato se resuelve a su instante UTC (`resolveInstant`) y su fin es
// `inicio + duración` como tiempo transcurrido. El intervalo real completo debe quedar dentro de los
// límites REALES del bloque y no solaparse con ninguna cita por sus instantes (P1).

const SLOT_MINUTES = 15;
const MINUTES_PER_HOUR = 60;

type Schedule = {
  startMin: number;
  endMin: number;
};

/// Cita con su intervalo de instantes autoritativos (`startsAt`/`endsAt`).
type Appointment = {
  startsAt: Date;
  endsAt: Date;
};

type Slot = {
  startMin: number;
  endMin: number;
};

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
  schedules: Schedule[]; // horarios del profesional para ese día (minutos locales)
  appointments: Appointment[]; // citas ya existentes (no canceladas), con instantes reales
  serviceDuration: number; // duración del servicio
  resolveInstant: (minuteOfDay: number) => Date | null;
  localMinuteOf: (instant: Date) => number;
}): Slot[] {
  const { schedules, appointments, serviceDuration, resolveInstant, localMinuteOf } =
    params;

  const slots: Slot[] = [];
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
