export type AppointmentLifecycleStatus =
  | "PENDING"
  | "CONFIRMED"
  | "CANCELLED"
  | "COMPLETED";

export type AppointmentLifecycleActor =
  | "CLIENT_PARTICIPANT"
  | "PROFESSIONAL_OWNER"
  | "SYSTEM";

export type AppointmentLifecycleCommand =
  | "CONFIRMED"
  | "CANCELLED"
  | "COMPLETED";

export const APPOINTMENT_CANCELLATION_CUTOFF_MS = 24 * 60 * 60 * 1000;

export class AppointmentTransitionRejectedError extends Error {
  constructor(message: string, readonly code: "TRANSITION" | "ACTOR" | "CUTOFF" | "TEMPORALITY") {
    super(message);
    this.name = "AppointmentTransitionRejectedError";
  }
}

export interface AppointmentLifecycleDecisionInput {
  from: AppointmentLifecycleStatus;
  to: AppointmentLifecycleCommand;
  actor: AppointmentLifecycleActor;
  now: Date;
  startsAt: Date | null;
  endsAt: Date | null;
}

/** Pure transition policy shared by HTTP commands and the lifecycle worker. */
export function assertAppointmentLifecycleTransition(
  input: AppointmentLifecycleDecisionInput,
): void {
  const { from, to, actor, now, startsAt, endsAt } = input;
  if (!Number.isFinite(now.getTime())) {
    throw new AppointmentTransitionRejectedError("El instante de decisión no es válido.", "TEMPORALITY");
  }

  if (to === "CONFIRMED") {
    if (from !== "PENDING") rejectTransition(from, to);
    if (actor !== "PROFESSIONAL_OWNER") rejectActor();
    if (!startsAt || !Number.isFinite(startsAt.getTime())) rejectTemporality();
    if (now.getTime() >= startsAt.getTime()) {
      throw new AppointmentTransitionRejectedError("No se puede confirmar una cita que ya inició.", "CUTOFF");
    }
    return;
  }

  if (to === "CANCELLED") {
    if (from !== "PENDING" && from !== "CONFIRMED") rejectTransition(from, to);
    if (actor === "SYSTEM") {
      if (from !== "PENDING") rejectTransition(from, to);
      if (!startsAt || !Number.isFinite(startsAt.getTime())) rejectTemporality();
      if (startsAt.getTime() > now.getTime()) {
        throw new AppointmentTransitionRejectedError("El worker solo cancela citas pendientes que ya iniciaron.", "CUTOFF");
      }
      return;
    }
    if (actor !== "CLIENT_PARTICIPANT" && actor !== "PROFESSIONAL_OWNER") rejectActor();
    if (!startsAt || !Number.isFinite(startsAt.getTime())) rejectTemporality();
    if (startsAt.getTime() - now.getTime() < APPOINTMENT_CANCELLATION_CUTOFF_MS) {
      throw new AppointmentTransitionRejectedError("La cancelación requiere al menos 24 horas de anticipación.", "CUTOFF");
    }
    return;
  }

  if (to === "COMPLETED") {
    if (from !== "CONFIRMED") rejectTransition(from, to);
    if (actor !== "SYSTEM") rejectActor();
    if (!endsAt || !Number.isFinite(endsAt.getTime())) rejectTemporality();
    if (endsAt.getTime() > now.getTime()) {
      throw new AppointmentTransitionRejectedError("El worker solo completa citas cuyo fin ya pasó.", "CUTOFF");
    }
    return;
  }

  rejectTransition(from, to);
}

export type PaymentTransitionActor = "PROFESSIONAL_OWNER" | "SYSTEM";
export type PaymentStatusValue = "PENDING" | "CONFIRMED" | "FAILED";
export type PaymentReasonCode =
  | "MANUAL_PAYMENT_RECEIVED"
  | "PAYMENT_ATTEMPT_FAILED"
  | "LATE_PAYMENT_RECEIVED";

export const APPOINTMENT_PAYMENT_AUDIT_READ = "APPOINTMENT_PAYMENT_AUDIT_READ" as const;

export function canReadAppointmentPaymentAudit(input: {
  actorUserId: number;
  professionalOwnerUserId: number;
  capabilityUserIds: readonly number[];
}): boolean {
  return input.actorUserId === input.professionalOwnerUserId || input.capabilityUserIds.includes(input.actorUserId);
}

export class PaymentTransitionRejectedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PaymentTransitionRejectedError";
  }
}

export function assertPaymentTransition(input: {
  from: PaymentStatusValue;
  to: PaymentStatusValue;
  actor: PaymentTransitionActor;
  reasonCode: string;
}): asserts input is typeof input & { reasonCode: PaymentReasonCode } {
  if (input.actor !== "PROFESSIONAL_OWNER") {
    throw new PaymentTransitionRejectedError("Solo el profesional titular puede registrar cambios de pago.");
  }
  const expectedReason: Partial<Record<`${PaymentStatusValue}->${PaymentStatusValue}`, PaymentReasonCode>> = {
    "PENDING->CONFIRMED": "MANUAL_PAYMENT_RECEIVED",
    "PENDING->FAILED": "PAYMENT_ATTEMPT_FAILED",
    "FAILED->CONFIRMED": "LATE_PAYMENT_RECEIVED",
  };
  const transition = `${input.from}->${input.to}` as `${PaymentStatusValue}->${PaymentStatusValue}`;
  if (expectedReason[transition] !== input.reasonCode) {
    throw new PaymentTransitionRejectedError("La transición de pago o su reasonCode no está permitida.");
  }
}

function rejectTransition(from: string, to: string): never {
  throw new AppointmentTransitionRejectedError(`Transición de cita no permitida: ${from} → ${to}.`, "TRANSITION");
}

function rejectActor(): never {
  throw new AppointmentTransitionRejectedError("El actor no está autorizado para esta transición.", "ACTOR");
}

function rejectTemporality(): never {
  throw new AppointmentTransitionRejectedError("La cita no tiene temporalidad autoritativa suficiente.", "TEMPORALITY");
}
