export {
  GUEST_RETENTION_MONTHS,
  addUtcMonths,
  calculateGuestEligibility,
} from "@/shared/retention/guest-retention-calculator";

export const MAX_RETENTION_JOB_ATTEMPTS = 10;
export const ANONYMIZED_GUEST_NAME = "Invitado Anonimizado";

export const GUEST_RETENTION_CAPABILITIES = {
  HOLD: "GUEST_RETENTION_HOLD",
  RETRY: "GUEST_RETENTION_RETRY",
} as const;

export type GuestRetentionCapability =
  (typeof GUEST_RETENTION_CAPABILITIES)[keyof typeof GUEST_RETENTION_CAPABILITIES];

/**
 * Calcula el próximo intento con retroceso exponencial desde 1 minuto hasta 24 horas.
 * attempt=1 -> 1 min
 * attempt=2 -> 2 min
 * attempt=3 -> 4 min ...
 * Cap en 24 horas (1440 min).
 */
export function calculateRetentionBackoff(attempt: number, now = new Date()): Date {
  const cappedAttempt = Math.max(1, Math.min(attempt, MAX_RETENTION_JOB_ATTEMPTS));
  const delayMinutes = Math.min(Math.pow(2, cappedAttempt - 1), 24 * 60);
  return new Date(now.getTime() + delayMinutes * 60 * 1000);
}

export interface GuestAppointmentCheck {
  id: number;
  status: string;
  endsAt: Date | null;
}

export interface GuestEligibilityResult {
  canAnonymize: boolean;
  reason?: string;
  hasIncompleteTemporality?: boolean;
  hasActiveAppointment?: boolean;
}

/**
 * Verifica si las citas de un invitado permiten o bloquean la anonimización.
 */
export function evaluateGuestAppointmentsForRetention(
  appointments: GuestAppointmentCheck[],
  now = new Date(),
): GuestEligibilityResult {
  if (appointments.length === 0) {
    return { canAnonymize: true };
  }

  for (const app of appointments) {
    if (app.endsAt === null) {
      return {
        canAnonymize: false,
        hasIncompleteTemporality: true,
        reason: `La cita legacy ${app.id} tiene temporalidad incompleta (endsAt nulo).`,
      };
    }

    if (app.status === "PENDING" || app.status === "CONFIRMED") {
      return {
        canAnonymize: false,
        hasActiveAppointment: true,
        reason: `La cita ${app.id} está activa en estado ${app.status}.`,
      };
    }

    if (app.endsAt > now) {
      return {
        canAnonymize: false,
        hasActiveAppointment: true,
        reason: `La cita ${app.id} finaliza en el futuro (${app.endsAt.toISOString()}).`,
      };
    }
  }

  return { canAnonymize: true };
}

