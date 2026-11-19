import { describe, expect, it } from "vitest";
import {
  calculateGuestEligibility,
  calculateRetentionBackoff,
  evaluateGuestAppointmentsForRetention,
  GUEST_RETENTION_MONTHS,
  MAX_RETENTION_JOB_ATTEMPTS,
} from "@/modules/appointments/domain/guest-retention";

describe("Políticas de Retención y Elegibilidad Guest (D0-12)", () => {
  it("calcula la elegibilidad a exactamente 24 meses del fin de la cita más reciente", () => {
    const endsAt = new Date("2026-06-15T12:00:00.000Z");
    const eligibleAt = calculateGuestEligibility(endsAt);

    const diffMonths =
      (eligibleAt.getUTCFullYear() - endsAt.getUTCFullYear()) * 12 +
      (eligibleAt.getUTCMonth() - endsAt.getUTCMonth());

    expect(diffMonths).toBe(GUEST_RETENTION_MONTHS);
    expect(eligibleAt.toISOString()).toBe("2028-06-15T12:00:00.000Z");
  });

  it("calcula la elegibilidad sin desbordamiento de mes para fechas límite (ej. 29 de febrero)", () => {
    // 2024 fue bisiesto (29 de febrero de 2024)
    const leapDay = new Date("2024-02-29T15:30:00.000Z");
    const eligibleAt = calculateGuestEligibility(leapDay);

    // 2026 no es bisiesto: debe ajustar al 28 de febrero de 2026 sin desbordar al 1 de marzo
    expect(eligibleAt.getUTCFullYear()).toBe(2026);
    expect(eligibleAt.getUTCMonth()).toBe(1); // Febrero
    expect(eligibleAt.getUTCDate()).toBe(28);
    expect(eligibleAt.getUTCHours()).toBe(15);
    expect(eligibleAt.getUTCMinutes()).toBe(30);
  });

  it("calcula el retroceso exponencial para intentos de 1 a 10 y hace cap en 24 horas", () => {
    const now = new Date("2026-01-01T00:00:00.000Z");

    const backoff1 = calculateRetentionBackoff(1, now);
    expect(backoff1.getTime() - now.getTime()).toBe(1 * 60 * 1000); // 1 minuto

    const backoff2 = calculateRetentionBackoff(2, now);
    expect(backoff2.getTime() - now.getTime()).toBe(2 * 60 * 1000); // 2 minutos

    const backoff3 = calculateRetentionBackoff(3, now);
    expect(backoff3.getTime() - now.getTime()).toBe(4 * 60 * 1000); // 4 minutos

    // Intento 10 y superior hace cap en 24 horas (1440 min)
    const backoff10 = calculateRetentionBackoff(MAX_RETENTION_JOB_ATTEMPTS, now);
    expect(backoff10.getTime() - now.getTime()).toBeLessThanOrEqual(24 * 60 * 60 * 1000);
  });

  describe("evaluateGuestAppointmentsForRetention", () => {
    const now = new Date("2026-06-01T00:00:00.000Z");
    const pastDate = new Date("2026-01-01T10:00:00.000Z");
    const futureDate = new Date("2026-07-01T10:00:00.000Z");

    it("permite la anonimización si todas las citas son pasadas y terminadas (COMPLETED/CANCELLED)", () => {
      const appointments = [
        { id: 1, status: "COMPLETED", endsAt: pastDate },
        { id: 2, status: "CANCELLED", endsAt: pastDate },
      ];

      const res = evaluateGuestAppointmentsForRetention(appointments, now);
      expect(res.canAnonymize).toBe(true);
    });

    it("bloquea la anonimización si existe alguna cita PENDING o CONFIRMED", () => {
      const withPending = [
        { id: 1, status: "COMPLETED", endsAt: pastDate },
        { id: 2, status: "PENDING", endsAt: pastDate },
      ];

      const res = evaluateGuestAppointmentsForRetention(withPending, now);
      expect(res.canAnonymize).toBe(false);
      expect(res.hasActiveAppointment).toBe(true);

      const withConfirmed = [
        { id: 3, status: "CONFIRMED", endsAt: pastDate },
      ];
      const resConfirmed = evaluateGuestAppointmentsForRetention(withConfirmed, now);
      expect(resConfirmed.canAnonymize).toBe(false);
    });

    it("bloquea la anonimización si alguna cita tiene fecha de fin en el futuro", () => {
      const appointments = [
        { id: 1, status: "COMPLETED", endsAt: futureDate },
      ];

      const res = evaluateGuestAppointmentsForRetention(appointments, now);
      expect(res.canAnonymize).toBe(false);
      expect(res.hasActiveAppointment).toBe(true);
    });

    it("bloquea la anonimización si existe alguna fila legacy con temporalidad incompleta (endsAt nulo)", () => {
      const appointments = [
        { id: 1, status: "COMPLETED", endsAt: null },
      ];

      const res = evaluateGuestAppointmentsForRetention(appointments, now);
      expect(res.canAnonymize).toBe(false);
      expect(res.hasIncompleteTemporality).toBe(true);
    });
  });
});

