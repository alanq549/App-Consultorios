/// ARCHIVO: tests/scheduling/availability-dst.unit.test.ts
/// Pruebas unitarias de la disponibilidad sobre **instantes reales** en transiciones DST (P1, D0-8).
///
/// Reproducen el defecto P1: comparar por minutos locales permitía aceptar una reserva cuyos
/// instantes reales se solapan con otra ya existente. En `America/New_York` el 2026-03-08 adelanta
/// 02:00→03:00, de modo que una cita de 01:30 + 60 min termina a las 03:30 locales (no a las
/// 02:30 nominales).

import { describe, it, expect } from "vitest";
import { generateAvailabilitySlots } from "@/modules/appointments/availability.util";
import {
  localMinutesOfDay,
  resolveZonedInstant,
  tryResolveZonedInstant,
  type CivilDate,
} from "@/shared/time/zoned-datetime";

const TZ = "America/New_York";
/// Domingo de cambio a horario de verano (2026-03-08): 02:00 → 03:00.
const springForward: CivilDate = { year: 2026, month: 3, day: 8 };
/// Domingo de retroceso a horario estándar (2026-11-01): 02:00 EDT → 01:00 EST (día de 25 h).
const fallBack: CivilDate = { year: 2026, month: 11, day: 1 };

const resolveAt = (civil: CivilDate) => (minuteOfDay: number) =>
  tryResolveZonedInstant(civil, minuteOfDay, TZ);
const localAt = (instant: Date) => localMinutesOfDay(instant, TZ);

describe("Disponibilidad sobre instantes reales — transición DST (P1)", () => {
  it("una cita 01:30 + 60 min termina realmente a las 03:30 locales", () => {
    const startsAt = resolveZonedInstant(springForward, 90, TZ);
    const endsAt = new Date(startsAt.getTime() + 60 * 60_000);

    expect(startsAt.toISOString()).toBe("2026-03-08T06:30:00.000Z");
    expect(endsAt.toISOString()).toBe("2026-03-08T07:30:00.000Z");
    // Minuto local real del fin: 03:30 (210), no la suma nominal 01:30+60 = 02:30 (150).
    expect(localMinutesOfDay(endsAt, TZ)).toBe(210);
  });

  it("no ofrece un inicio cuyos instantes reales se solapan con una cita existente", () => {
    const appointmentStart = resolveZonedInstant(springForward, 90, TZ); // 01:30 → 06:30Z
    const appointmentEnd = new Date(appointmentStart.getTime() + 60 * 60_000); // → 07:30Z

    const slots = generateAvailabilitySlots({
      schedules: [{ startMin: 0, endMin: 480 }], // bloque 00:00–08:00 local
      appointments: [{ startsAt: appointmentStart, endsAt: appointmentEnd }],
      serviceDuration: 60,
      resolveInstant: resolveAt(springForward),
      localMinuteOf: localAt,
    });

    const starts = slots.map((slot) => slot.startMin);

    // 03:00 local (180) = 07:00Z–08:00Z: se solapa 30 min con la cita (06:30Z–07:30Z). Con la
    // comparación previa por minutos locales (endMin nominal 150 < 180) se habría ofrecido.
    expect(starts).not.toContain(180);
    // El propio inicio (01:30) y los minutos locales inexistentes (02:00–02:45 DST) tampoco se
    // ofrecen.
    expect(starts).not.toContain(90);
    expect(starts).not.toContain(120);

    // 03:30 local (210) = 07:30Z–08:30Z: arranca justo al terminar la cita → disponible.
    expect(starts).toContain(210);

    // El fin reportado del slot es también el minuto local real (07:30Z + 60 min = 08:30Z → 04:30).
    const slot210 = slots.find((slot) => slot.startMin === 210);
    expect(slot210?.endMin).toBe(270);
  });

  it("cierra el bloque si un límite cae en la hora inexistente por DST", () => {
    const slots = generateAvailabilitySlots({
      schedules: [{ startMin: 0, endMin: 150 }], // 00:00–02:30; el fin (02:30) no existe ese día
      appointments: [],
      serviceDuration: 30,
      resolveInstant: resolveAt(springForward),
      localMinuteOf: localAt,
    });

    expect(slots).toEqual([]);
  });

  it("ofrece un inicio cuya duración cruza el retroceso DST (día de 25 h)", () => {
    const slots = generateAvailabilitySlots({
      schedules: [{ startMin: 30, endMin: 120 }], // 00:30–02:00 local
      appointments: [],
      serviceDuration: 120,
      resolveInstant: resolveAt(fallBack),
      localMinuteOf: localAt,
    });

    // 00:30 EDT (04:30Z) + 120 min de tiempo transcurrido = 06:30Z = 01:30 EST, que cabe dentro
    // del bloque real 04:30Z–07:00Z. La cota previa por minutos de pared (`30 + 120 <= 120`)
    // descartaba este slot válido porque el día tiene 25 horas.
    expect(slots).toContainEqual({ startMin: 30, endMin: 90 });
  });
});
