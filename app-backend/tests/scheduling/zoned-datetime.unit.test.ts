/// ARCHIVO: tests/scheduling/zoned-datetime.unit.test.ts
/// Pruebas unitarias de la semántica temporal de Fase 6 — Misión 1 (D0-1/D0-2/D0-8).
///
/// Cubren: fecha civil, día de la semana ISO (domingo = 7), límites del día, validación de zona
/// IANA y transiciones DST (hora inexistente y hora ambigua). Todas las aserciones son
/// independientes de la zona horaria del proceso.

import { describe, it, expect } from "vitest";
import {
  AmbiguousLocalTimeError,
  InvalidCivilDateError,
  InvalidTimeZoneError,
  NonexistentLocalTimeError,
  assertValidTimeZone,
  civilDateInTimeZone,
  civilDateToUtcMidnight,
  civilDayLengthMinutes,
  formatCivilDate,
  isValidMinuteOfDay,
  isValidTimeZone,
  localMinutesOfDay,
  parseCivilDate,
  resolveZonedInstant,
  toIsoWeekday,
  tryResolveZonedInstant,
  type CivilDate,
} from "@/shared/time/zoned-datetime";
import { appointmentInstants } from "@/shared/time/appointment-datetime";
import { CreateScheduleSchema } from "@/modules/schedule/schedule.dto";

const civil = (year: number, month: number, day: number): CivilDate => ({
  year,
  month,
  day,
});

describe("Fase 6 — Semántica temporal con zona IANA", () => {
  describe("parseCivilDate / formatCivilDate", () => {
    it("descompone y serializa una fecha civil válida sin depender del proceso", () => {
      const parsed = parseCivilDate("2026-11-20");
      expect(parsed).toEqual(civil(2026, 11, 20));
      expect(formatCivilDate(parsed)).toBe("2026-11-20");
    });

    it("rechaza formatos mal formados y días fuera de calendario", () => {
      expect(() => parseCivilDate("2026-1-5")).toThrow(InvalidCivilDateError);
      expect(() => parseCivilDate("2026/01/05")).toThrow(InvalidCivilDateError);
      expect(() => parseCivilDate("2026-02-30")).toThrow(InvalidCivilDateError);
      expect(() => parseCivilDate("2026-13-01")).toThrow(InvalidCivilDateError);
    });

    it("acepta el 29 de febrero en año bisiesto y rechaza el 29 en año no bisiesto", () => {
      expect(formatCivilDate(parseCivilDate("2024-02-29"))).toBe("2024-02-29");
      expect(() => parseCivilDate("2026-02-29")).toThrow(InvalidCivilDateError);
    });

    it("codifica la fecha civil como medianoche UTC (no como medianoche local)", () => {
      const instant = civilDateToUtcMidnight(civil(2026, 11, 20));
      expect(instant.toISOString()).toBe("2026-11-20T00:00:00.000Z");
    });
  });

  describe("toIsoWeekday (D0-2)", () => {
    it("asigna 7 al domingo y 1 al lunes", () => {
      // 2026-01-04 es domingo; 2026-01-05 es lunes.
      expect(toIsoWeekday(civil(2026, 1, 4))).toBe(7);
      expect(toIsoWeekday(civil(2026, 1, 5))).toBe(1);
    });

    it("conserva el mismo día lógico en el límite de año", () => {
      // 2025-12-31 es miércoles (3); 2026-01-01 es jueves (4).
      expect(toIsoWeekday(civil(2025, 12, 31))).toBe(3);
      expect(toIsoWeekday(civil(2026, 1, 1))).toBe(4);
    });

    it("el domingo nunca se mapea a 0 (siempre ISO 1–7)", () => {
      const weekdays = [1, 2, 3, 4, 5, 6, 7].map((day) =>
        toIsoWeekday(civil(2026, 1, day + 3)), // 2026-01-04 (dom) … 2026-01-10 (sáb)
      );
      expect(weekdays).toEqual([7, 1, 2, 3, 4, 5, 6]);
      expect(weekdays).not.toContain(0);
    });
  });

  describe("isValidTimeZone / assertValidTimeZone", () => {
    it("acepta identificadores IANA reales", () => {
      expect(isValidTimeZone("America/Mexico_City")).toBe(true);
      expect(isValidTimeZone("UTC")).toBe(true);
      expect(isValidTimeZone("Europe/Madrid")).toBe(true);
    });

    it("rechaza identificadores inexistentes o de tipo erróneo", () => {
      expect(isValidTimeZone("America/Atlantis")).toBe(false);
      expect(isValidTimeZone("")).toBe(false);
      expect(isValidTimeZone(42)).toBe(false);
      expect(() => assertValidTimeZone("Nope/Zone")).toThrow(InvalidTimeZoneError);
    });
  });

  describe("resolveZonedInstant — offset real de la zona", () => {
    it("interpreta los minutos locales en la zona indicada, no en UTC", () => {
      // 09:00 en México (UTC-6 en enero) → 15:00 UTC.
      const instant = resolveZonedInstant(civil(2026, 1, 5), 9 * 60, "America/Mexico_City");
      expect(instant.toISOString()).toBe("2026-01-05T15:00:00.000Z");
    });

    it("produce el mismo instante que la interpretación UTC cuando la zona es UTC", () => {
      const instant = resolveZonedInstant(civil(2026, 1, 5), 9 * 60, "UTC");
      expect(instant.toISOString()).toBe("2026-01-05T09:00:00.000Z");
    });
  });

  describe("DST (D0-8)", () => {
    // America/New_York: adelanta el 2026-03-08 (02:00→03:00) y retrocede el 2026-11-01 (02:00→01:00).
    it("rechaza una hora local inexistente (salto hacia adelante)", () => {
      expect(() =>
        resolveZonedInstant(civil(2026, 3, 8), 2 * 60 + 30, "America/New_York"),
      ).toThrow(NonexistentLocalTimeError);
      expect(tryResolveZonedInstant(civil(2026, 3, 8), 150, "America/New_York")).toBeNull();
    });

    it("rechaza una hora local ambigua (retroceso)", () => {
      expect(() =>
        resolveZonedInstant(civil(2026, 11, 1), 60 + 30, "America/New_York"),
      ).toThrow(AmbiguousLocalTimeError);
      expect(tryResolveZonedInstant(civil(2026, 11, 1), 90, "America/New_York")).toBeNull();
    });

    it("acepta una hora local única fuera de la transición", () => {
      const instant = resolveZonedInstant(civil(2026, 3, 8), 5 * 60, "America/New_York");
      expect(instant).not.toBeNull();
      expect(tryResolveZonedInstant(civil(2026, 3, 8), 300, "America/New_York")).not.toBeNull();
    });

    it("mide días de 23 y 25 horas en la transición; 24 en zona sin DST", () => {
      expect(civilDayLengthMinutes(civil(2026, 3, 8), "America/New_York")).toBe(23 * 60);
      expect(civilDayLengthMinutes(civil(2026, 11, 1), "America/New_York")).toBe(25 * 60);
      expect(civilDayLengthMinutes(civil(2026, 3, 8), "America/Mexico_City")).toBe(24 * 60);
    });
  });

  describe("localMinutesOfDay / civilDateInTimeZone", () => {
    it("deriva los minutos locales y la fecha civil vigente en la zona", () => {
      const instant = new Date("2026-01-05T02:30:00.000Z");
      // En México (UTC-6) corresponde al día anterior, 20:30 local.
      expect(localMinutesOfDay(instant, "America/Mexico_City")).toBe(20 * 60 + 30);
      expect(civilDateInTimeZone(instant, "America/Mexico_City")).toEqual(civil(2026, 1, 4));
      // En UTC sigue siendo el 5 a las 02:30.
      expect(localMinutesOfDay(instant, "UTC")).toBe(2 * 60 + 30);
      expect(civilDateInTimeZone(instant, "UTC")).toEqual(civil(2026, 1, 5));
    });
  });

  describe("límites del día (isValidMinuteOfDay)", () => {
    it("acepta 0 y 1439 y rechaza negativos, 1440 y no enteros", () => {
      expect(isValidMinuteOfDay(0)).toBe(true);
      expect(isValidMinuteOfDay(1439)).toBe(true);
      expect(isValidMinuteOfDay(1440)).toBe(false);
      expect(isValidMinuteOfDay(-1)).toBe(false);
      expect(isValidMinuteOfDay(30.5)).toBe(false);
    });
  });

  describe("appointmentInstants — instantes autoritativos con fallback D0-1", () => {
    it("prefiere startsAt/endsAt persistidos cuando existen", () => {
      const startsAt = new Date("2026-06-01T15:00:00.000Z");
      const endsAt = new Date("2026-06-01T15:30:00.000Z");
      const { startsAt: s, endsAt: e } = appointmentInstants({
        date: civilDateToUtcMidnight(civil(2026, 6, 1)),
        startMin: 600,
        endMin: 630,
        startsAt,
        endsAt,
      });
      expect(s).toEqual(startsAt);
      expect(e).toEqual(endsAt);
    });

    it("cae al mapping legacy (fecha UTC + minutos como UTC) en filas sin instantes", () => {
      const { startsAt, endsAt } = appointmentInstants({
        date: civilDateToUtcMidnight(civil(2026, 6, 1)),
        startMin: 600,
        endMin: 660,
        startsAt: null,
        endsAt: null,
      });
      expect(startsAt.toISOString()).toBe("2026-06-01T10:00:00.000Z");
      expect(endsAt.toISOString()).toBe("2026-06-01T11:00:00.000Z");
    });
  });

  describe("DTO de Schedule — normalización ISO (D0-2)", () => {
    const base = { startMin: 600, endMin: 660 };

    it("normaliza el domingo histórico 0 → 7 y conserva 1–6", () => {
      expect(CreateScheduleSchema.parse({ ...base, dayOfWeek: 0 }).dayOfWeek).toBe(7);
      expect(CreateScheduleSchema.parse({ ...base, dayOfWeek: 7 }).dayOfWeek).toBe(7);
      expect(CreateScheduleSchema.parse({ ...base, dayOfWeek: 1 }).dayOfWeek).toBe(1);
      expect(CreateScheduleSchema.parse({ ...base, dayOfWeek: 6 }).dayOfWeek).toBe(6);
    });

    it("rechaza valores fuera del rango 0–7", () => {
      expect(() => CreateScheduleSchema.parse({ ...base, dayOfWeek: 8 })).toThrow();
      expect(() => CreateScheduleSchema.parse({ ...base, dayOfWeek: -1 })).toThrow();
    });
  });
});
