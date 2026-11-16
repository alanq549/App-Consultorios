/// ARCHIVO: tests/scheduling/schedule-policy.unit.test.ts
/// Pruebas unitarias de la política pura de agenda (Fase 6, Misión 3 — D0-2/D0-6/D0-7/D0-8).
///
/// Cubren, sin base de datos ni zona del proceso:
/// 1. Convención ISO `1=lunes … 7=domingo`.
/// 2. Rango de bloque: `0 ≤ startMin < endMin ≤ 1440` y múltiplos de 15.
/// 3. Solapamiento entre bloques del mismo día (intervalos semiabiertos: adyacentes no solapan).
/// 4. Resolución del intervalo autoritativo de una cita activa (instantes, legacy canónico,
///    instantes mixtos y filas no canónicas → fail-closed).
/// 5. Cobertura de la cita por los bloques resultantes, incluida la jornada con límite DST no
///    representable (bloque cerrado ese día).

import { describe, expect, it } from "vitest";
import {
  assertValidBlockRange,
  assertValidIsoWeekday,
  isAppointmentCovered,
  overlapsAnyBlock,
  resolveCoverageInterval,
  InvalidScheduleRangeError,
  type ActiveAppointmentSnapshot,
  type BlockWindow,
} from "@/modules/scheduling";

/// ISO weekday (1=lunes … 7=domingo) de un instante expresado en UTC.
function isoWeekdayOf(instant: Date): number {
  const jsDay = instant.getUTCDay();
  return jsDay === 0 ? 7 : jsDay;
}

/// Snapshot de una cita activa reutilizable en las pruebas de cobertura.
function snapshot(
  overrides: Partial<ActiveAppointmentSnapshot> = {},
): ActiveAppointmentSnapshot {
  return {
    date: new Date("2026-06-15T00:00:00.000Z"),
    startMin: 600,
    endMin: 630,
    startsAt: null,
    endsAt: null,
    timeZone: null,
    ...overrides,
  };
}

describe("Política de agenda — convención de día ISO (D0-2)", () => {
  it("acepta los días 1..7", () => {
    for (const day of [1, 2, 3, 4, 5, 6, 7]) {
      expect(() => assertValidIsoWeekday(day)).not.toThrow();
    }
  });

  it("rechaza 0, 8, negativos y no enteros", () => {
    for (const day of [0, 8, -1, 1.5, Number.NaN]) {
      expect(() => assertValidIsoWeekday(day)).toThrow(InvalidScheduleRangeError);
    }
  });
});

describe("Política de agenda — rango de bloque (D0-7)", () => {
  it("acepta múltiplos de 15 dentro del día, incluido el fin en 1440", () => {
    expect(() => assertValidBlockRange(0, 1440)).not.toThrow();
    expect(() => assertValidBlockRange(540, 600)).not.toThrow();
  });

  it("rechaza un fin menor o igual al inicio", () => {
    expect(() => assertValidBlockRange(600, 600)).toThrow(InvalidScheduleRangeError);
    expect(() => assertValidBlockRange(600, 540)).toThrow(InvalidScheduleRangeError);
  });

  it("rechaza límites fuera del día", () => {
    expect(() => assertValidBlockRange(-15, 60)).toThrow(InvalidScheduleRangeError);
    expect(() => assertValidBlockRange(1440, 1500)).toThrow(InvalidScheduleRangeError);
    expect(() => assertValidBlockRange(1410, 1455)).toThrow(InvalidScheduleRangeError);
  });

  it("rechaza límites que no son múltiplos de 15", () => {
    expect(() => assertValidBlockRange(541, 600)).toThrow(InvalidScheduleRangeError);
    expect(() => assertValidBlockRange(540, 601)).toThrow(InvalidScheduleRangeError);
  });
});

describe("Política de agenda — solapamiento entre bloques (D0-5)", () => {
  const blocks: BlockWindow[] = [{ dayOfWeek: 1, startMin: 540, endMin: 600 }];

  it("detecta solape en el mismo día", () => {
    expect(overlapsAnyBlock(blocks, 1, 570, 630)).toBe(true);
    expect(overlapsAnyBlock(blocks, 1, 480, 600)).toBe(true);
    expect(overlapsAnyBlock(blocks, 1, 540, 600)).toBe(true);
  });

  it("no considera solape a bloques adyacentes (intervalos semiabiertos)", () => {
    expect(overlapsAnyBlock(blocks, 1, 600, 660)).toBe(false);
    expect(overlapsAnyBlock(blocks, 1, 480, 540)).toBe(false);
  });

  it("no solapa en otro día", () => {
    expect(overlapsAnyBlock(blocks, 2, 570, 630)).toBe(false);
  });
});

describe("Política de agenda — intervalo autoritativo de una cita activa (D0-1)", () => {
  it("usa los instantes persistidos y la zona snapshot", () => {
    const startsAt = new Date("2026-06-15T10:00:00.000Z");
    const endsAt = new Date("2026-06-15T10:30:00.000Z");

    const interval = resolveCoverageInterval(
      snapshot({ startsAt, endsAt, timeZone: "America/Mexico_City" }),
    );

    expect(interval).toEqual({
      startsAt,
      endsAt,
      timeZone: "America/Mexico_City",
    });
  });

  it("trata como irresoluble una cita con instantes pero sin zona snapshot", () => {
    const interval = resolveCoverageInterval(
      snapshot({
        startsAt: new Date("2026-06-15T10:00:00.000Z"),
        endsAt: new Date("2026-06-15T10:30:00.000Z"),
        timeZone: null,
      }),
    );

    expect(interval).toBeNull();
  });

  it("mapea la fila legacy canónica (sin instantes) a UTC", () => {
    const interval = resolveCoverageInterval(snapshot());

    expect(interval).toEqual({
      startsAt: new Date("2026-06-15T10:00:00.000Z"),
      endsAt: new Date("2026-06-15T10:30:00.000Z"),
      timeZone: "UTC",
    });
  });

  it("trata como irresoluble una fila con instantes mixtos", () => {
    const interval = resolveCoverageInterval(
      snapshot({
        startsAt: new Date("2026-06-15T10:00:00.000Z"),
        endsAt: null,
        timeZone: "UTC",
      }),
    );

    expect(interval).toBeNull();
  });

  it("trata como irresoluble una fila no canónica sin instantes", () => {
    const interval = resolveCoverageInterval(
      snapshot({ date: new Date("2026-06-15T08:00:00.000Z") }),
    );

    expect(interval).toBeNull();
  });
});

describe("Política de agenda — cobertura de citas por los bloques resultantes (D0-6/D0-8)", () => {
  const startsAt = new Date("2026-06-15T10:00:00.000Z");
  const endsAt = new Date("2026-06-15T10:30:00.000Z");
  const dayOfWeek = isoWeekdayOf(startsAt);

  it("considera cubierta una cita íntegramente dentro de un bloque de su día", () => {
    const covered = isAppointmentCovered(
      { startsAt, endsAt, timeZone: "UTC" },
      [{ dayOfWeek, startMin: 540, endMin: 660 }],
    );

    expect(covered).toBe(true);
  });

  it("no considera cubierta una cita que excede el fin del bloque", () => {
    const covered = isAppointmentCovered(
      { startsAt, endsAt, timeZone: "UTC" },
      [{ dayOfWeek, startMin: 540, endMin: 600 }],
    );

    expect(covered).toBe(false);
  });

  it("no considera cubierta una cita de otro día", () => {
    const otherDay = dayOfWeek === 7 ? 1 : dayOfWeek + 1;

    const covered = isAppointmentCovered(
      { startsAt, endsAt, timeZone: "UTC" },
      [{ dayOfWeek: otherDay, startMin: 540, endMin: 660 }],
    );

    expect(covered).toBe(false);
  });

  it("cierra el bloque cuando un límite no es representable por DST (America/New_York)", () => {
    /// 2026-03-08: retroceso horario de primavera; las 02:00–03:00 locales no existen.
    const dstZone = "America/New_York";
    const appointmentStart = new Date("2026-03-08T14:00:00.000Z"); // 10:00 EDT
    const appointmentEnd = new Date("2026-03-08T14:30:00.000Z");
    const dstDay = isoWeekdayOf(new Date("2026-03-08T12:00:00.000Z"));

    /// Bloque 02:00–03:00 local: ambos límites inexistentes → bloque cerrado ese día.
    const closed = isAppointmentCovered(
      {
        startsAt: appointmentStart,
        endsAt: appointmentEnd,
        timeZone: dstZone,
      },
      [{ dayOfWeek: dstDay, startMin: 120, endMin: 180 }],
    );

    expect(closed).toBe(false);

    /// Bloque 09:00–12:00 local (13:00–16:00 UTC): cubre la cita (10:00–10:30 EDT) con instantes
    /// únicos en una jornada con transición DST.
    const open = isAppointmentCovered(
      {
        startsAt: appointmentStart,
        endsAt: appointmentEnd,
        timeZone: dstZone,
      },
      [{ dayOfWeek: dstDay, startMin: 540, endMin: 720 }],
    );

    expect(open).toBe(true);
  });
});
