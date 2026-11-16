/// ARCHIVO: tests/scheduling/slot-policy.unit.test.ts
/// Pruebas unitarias de la política pura de slots de disponibilidad (Fase 6, Misión 4 — D0-4/D0-7).
///
/// La política decide sobre **instantes reales**; aquí se usan los resolutores reales con la zona
/// `UTC` (sin transiciones DST) para fijar de forma determinista el incremento de 15 min, la
/// duración completa (sin slots parciales), los buffers 0, los extremos del día y la
/// concatenación de bloques. Las transiciones DST se cubren en `availability-dst.unit.test.ts`.

import { describe, it, expect } from "vitest";
import {
  generateAvailabilitySlots,
  isBlockAlignedStart,
} from "@/modules/scheduling";
import {
  localMinutesOfDay,
  tryResolveZonedInstant,
  type CivilDate,
} from "@/shared/time/zoned-datetime";

const TZ = "UTC";
/// Miércoles cualquiera: `UTC` no tiene DST, así que el día tiene 24 h exactas.
const civil: CivilDate = { year: 2026, month: 6, day: 3 };

const resolveInstant = (minuteOfDay: number): Date | null =>
  tryResolveZonedInstant(civil, minuteOfDay, TZ);
const localMinuteOf = (instant: Date): number => localMinutesOfDay(instant, TZ);

/// Ejecuta la política con los resolutores del escenario (evita repetir la inyección por prueba).
function slots(params: {
  schedules: { startMin: number; endMin: number }[];
  appointments?: { startsAt: Date; endsAt: Date }[];
  serviceDuration: number;
}) {
  return generateAvailabilitySlots({
    schedules: params.schedules,
    appointments: params.appointments ?? [],
    serviceDuration: params.serviceDuration,
    resolveInstant,
    localMinuteOf,
  });
}

describe("Política de slots de disponibilidad (D0-7)", () => {
  it("alinea los inicios al incremento de 15 min desde el inicio del bloque y exige la duración completa", () => {
    const result = slots({
      schedules: [{ startMin: 540, endMin: 660 }], // 09:00–11:00
      serviceDuration: 30,
    });

    expect(result.map((slot) => slot.startMin)).toEqual([
      540, 555, 570, 585, 600, 615, 630,
    ]);
    // Cada slot reporta su fin local como inicio + duración (sin buffers).
    expect(result[0]).toEqual({ startMin: 540, endMin: 570 });
    expect(result[result.length - 1]).toEqual({ startMin: 630, endMin: 660 });
  });

  it("no ofrece slots parciales cuando la duración no encaja hasta el fin del bloque", () => {
    // Bloque 09:00–11:00 (540–660) con servicio de 50 min: el último inicio que cabe es 600
    // (600+50=650 ≤ 660); 615 no cabe (665 > 660) y los 10 min sobrantes no se ofrecen.
    const result = slots({
      schedules: [{ startMin: 540, endMin: 660 }],
      serviceDuration: 50,
    });

    expect(result.map((slot) => slot.startMin)).toEqual([540, 555, 570, 585, 600]);
    expect(result[result.length - 1]).toEqual({ startMin: 600, endMin: 650 });
  });

  it("con buffers 0 ofrece el inicio adyacente al fin de una cita y descarta los solapados", () => {
    // Cita 09:30–10:00 (570–600). Con buffers 0: 540 termina exactamente al empezar la cita y 600
    // empieza exactamente al terminar. Los inicios que se solapan (555–585) se excluyen.
    const startsAt = resolveInstant(570)!;
    const endsAt = resolveInstant(600)!;

    const result = slots({
      schedules: [{ startMin: 540, endMin: 660 }],
      appointments: [{ startsAt, endsAt }],
      serviceDuration: 30,
    });

    expect(result.map((slot) => slot.startMin)).toEqual([540, 600, 615, 630]);
  });

  it("distintas duraciones producen distintos conjuntos de inicios", () => {
    const duration30 = slots({
      schedules: [{ startMin: 540, endMin: 660 }],
      serviceDuration: 30,
    });
    const duration60 = slots({
      schedules: [{ startMin: 540, endMin: 660 }],
      serviceDuration: 60,
    });

    expect(duration30.map((slot) => slot.startMin)).toEqual([
      540, 555, 570, 585, 600, 615, 630,
    ]);
    expect(duration60.map((slot) => slot.startMin)).toEqual([
      540, 555, 570, 585, 600,
    ]);
  });

  it("cubre los extremos del día con un bloque de 00:00 a 24:00", () => {
    const result = slots({
      schedules: [{ startMin: 0, endMin: 1440 }],
      serviceDuration: 30,
    });
    const starts = result.map((slot) => slot.startMin);

    expect(starts[0]).toBe(0);
    // El último inicio que cabe termina exactamente a la medianoche del día siguiente; 1425 no cabe.
    expect(starts[starts.length - 1]).toBe(1410);
    expect(starts).not.toContain(1425);
    // `endMin` es el minuto local del fin real: al caer en la medianoche del día siguiente es 0
    // (el contrato admite `endMin < startMin` cuando el fin cruza medianoche).
    expect(result[result.length - 1]).toEqual({ startMin: 1410, endMin: 0 });
  });

  it("concatena varios bloques del mismo día en el orden recibido", () => {
    const result = slots({
      schedules: [
        { startMin: 540, endMin: 600 },
        { startMin: 720, endMin: 780 },
      ],
      serviceDuration: 30,
    });

    expect(result.map((slot) => slot.startMin)).toEqual([
      540, 555, 570, 720, 735, 750,
    ]);
  });

  it("no ofrece nada si la duración del servicio excede el bloque", () => {
    const result = slots({
      schedules: [{ startMin: 540, endMin: 600 }],
      serviceDuration: 90,
    });

    expect(result).toEqual([]);
  });
});

describe("Alineación de inicio de slot (D0-7)", () => {
  it("acepta inicios alcanzables desde el inicio del bloque en pasos de 15 min", () => {
    // Bloque 09:00–11:00 (540): 540, 555, 570 … siempre alineados.
    expect(isBlockAlignedStart(540, 540)).toBe(true);
    expect(isBlockAlignedStart(540, 555)).toBe(true);
    expect(isBlockAlignedStart(540, 660)).toBe(true);
  });

  it("rechaza inicios que no son múltiplos del incremento respecto del inicio del bloque", () => {
    // 09:30 (570) es válido; 09:31 (571) y 09:15 (555) no lo son desde un bloque 09:05.
    expect(isBlockAlignedStart(540, 571)).toBe(false);
    // La alineación se ancla al inicio del bloque, no a la medianoche: con inicio 545 (09:05),
    // 555 (09:15, múltiplo de 15 desde medianoche) NO es un slot válido, pero 560 (09:20) sí.
    expect(isBlockAlignedStart(545, 555)).toBe(false);
    expect(isBlockAlignedStart(545, 560)).toBe(true);
  });
});
