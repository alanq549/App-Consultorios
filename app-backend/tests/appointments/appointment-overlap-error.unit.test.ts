/// ARCHIVO: tests/appointments/appointment-overlap-error.unit.test.ts
/// Pruebas unitarias del traductor de la violación de exclusión de citas (Fase 6, Misión 5 / D0-5).
/// Prisma no expone un código dedicado para `EXCLUDE`, por lo que la detección acepta varias formas
/// del error: el SQLSTATE `23P01` en `meta.code` y el nombre de la constraint en `message`,
/// `meta.message` o `meta.database_error`.

import { describe, expect, it } from "vitest";
import { isAppointmentOverlapViolation } from "@/modules/appointments/appointment-overlap-error";

describe("isAppointmentOverlapViolation", () => {
  it("detecta el SQLSTATE 23P01 en meta.code", () => {
    expect(
      isAppointmentOverlapViolation({ code: "P2004", meta: { code: "23P01" } }),
    ).toBe(true);
  });

  it("detecta el nombre de la constraint en meta.database_error", () => {
    expect(
      isAppointmentOverlapViolation({
        code: "P2004",
        meta: {
          database_error:
            'conflicting key value violates exclusion constraint "Appointment_no_overlap_per_professional"',
        },
      }),
    ).toBe(true);
  });

  it("detecta el SQLSTATE 23P01 embebido en el mensaje de un error de SQL crudo (P2010)", () => {
    expect(
      isAppointmentOverlapViolation({
        code: "P2010",
        meta: { code: "23P01", message: "Raw query failed. Code: `23P01`." },
      }),
    ).toBe(true);
  });

  it("no confunde un error ajeno (p. ej. P2002 de unicidad) con la exclusión", () => {
    expect(
      isAppointmentOverlapViolation({ code: "P2002", meta: { target: ["email"] } }),
    ).toBe(false);
  });

  it("devuelve false para errores genéricos o valores no objeto", () => {
    expect(isAppointmentOverlapViolation(new Error("boom"))).toBe(false);
    expect(isAppointmentOverlapViolation(null)).toBe(false);
    expect(isAppointmentOverlapViolation(undefined)).toBe(false);
    expect(isAppointmentOverlapViolation("23P01")).toBe(false);
  });
});
