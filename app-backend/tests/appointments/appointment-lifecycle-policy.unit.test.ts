import { describe, expect, it } from "vitest";
import { ReadAppointmentPaymentAuditQuerySchema } from "@/modules/appointments/appointments.dto";
import {
  AppointmentTransitionRejectedError,
  assertAppointmentLifecycleTransition,
  assertPaymentTransition,
  canReadAppointmentPaymentAudit,
} from "@/modules/appointments/domain/appointment-lifecycle-policy";

const now = new Date("2030-01-01T00:00:00.000Z");
const hours = (value: number) => new Date(now.getTime() + value * 60 * 60 * 1000);

describe("Appointment lifecycle policy", () => {
  it("allows professional confirmation only before startsAt", () => {
    expect(() => assertAppointmentLifecycleTransition({
      from: "PENDING", to: "CONFIRMED", actor: "PROFESSIONAL_OWNER", now,
      startsAt: hours(1), endsAt: hours(2),
    })).not.toThrow();
    expect(() => assertAppointmentLifecycleTransition({
      from: "PENDING", to: "CONFIRMED", actor: "PROFESSIONAL_OWNER", now,
      startsAt: now, endsAt: hours(1),
    })).toThrow(/ya inició/);
  });

  it("allows participant/owner cancellation at exactly 24 hours and rejects late cancellation", () => {
    for (const actor of ["CLIENT_PARTICIPANT", "PROFESSIONAL_OWNER"] as const) {
      expect(() => assertAppointmentLifecycleTransition({
        from: "CONFIRMED", to: "CANCELLED", actor, now,
        startsAt: hours(24), endsAt: hours(25),
      })).not.toThrow();
      expect(() => assertAppointmentLifecycleTransition({
        from: "PENDING", to: "CANCELLED", actor, now,
        startsAt: new Date(hours(24).getTime() - 1),
        endsAt: hours(25),
      })).toThrow(/24 horas/);
    }
  });

  it("allows only worker expiry transitions and treats terminal states as terminal", () => {
    expect(() => assertAppointmentLifecycleTransition({
      from: "PENDING", to: "CANCELLED", actor: "SYSTEM", now,
      startsAt: now, endsAt: hours(1),
    })).not.toThrow();
    expect(() => assertAppointmentLifecycleTransition({
      from: "CONFIRMED", to: "COMPLETED", actor: "SYSTEM", now,
      startsAt: hours(-2), endsAt: now,
    })).not.toThrow();
    expect(() => assertAppointmentLifecycleTransition({
      from: "CANCELLED", to: "CONFIRMED", actor: "PROFESSIONAL_OWNER", now,
      startsAt: hours(1), endsAt: hours(2),
    })).toThrow(AppointmentTransitionRejectedError);
    expect(() => assertAppointmentLifecycleTransition({
      from: "PENDING", to: "COMPLETED", actor: "SYSTEM", now,
      startsAt: hours(-1), endsAt: now,
    })).toThrow(AppointmentTransitionRejectedError);
  });
});

describe("Payment transition policy", () => {
  it.each([
    ["PENDING", "CONFIRMED", "MANUAL_PAYMENT_RECEIVED"],
    ["PENDING", "FAILED", "PAYMENT_ATTEMPT_FAILED"],
    ["FAILED", "CONFIRMED", "LATE_PAYMENT_RECEIVED"],
  ] as const)("allows %s → %s with its approved reason", (from, to, reasonCode) => {
    expect(() => assertPaymentTransition({
      from, to, reasonCode, actor: "PROFESSIONAL_OWNER",
    })).not.toThrow();
  });

  it("rejects payment transitions without the owner and exact reason code", () => {
    expect(() => assertPaymentTransition({
      from: "PENDING", to: "CONFIRMED", reasonCode: "MANUAL_PAYMENT_RECEIVED", actor: "SYSTEM",
    })).toThrow();
    expect(() => assertPaymentTransition({
      from: "CONFIRMED", to: "FAILED", reasonCode: "PAYMENT_ATTEMPT_FAILED", actor: "PROFESSIONAL_OWNER",
    })).toThrow();
    expect(() => assertPaymentTransition({
      from: "PENDING", to: "FAILED", reasonCode: "FREE_TEXT", actor: "PROFESSIONAL_OWNER",
    })).toThrow();
  });
});

describe("Payment audit access", () => {
  it("allows only the appointment owner or explicitly granted users", () => {
    const capabilityUserIds = [30, 31];
    expect(canReadAppointmentPaymentAudit({ actorUserId: 20, professionalOwnerUserId: 20, capabilityUserIds })).toBe(true);
    expect(canReadAppointmentPaymentAudit({ actorUserId: 30, professionalOwnerUserId: 20, capabilityUserIds })).toBe(true);
    expect(canReadAppointmentPaymentAudit({ actorUserId: 40, professionalOwnerUserId: 20, capabilityUserIds })).toBe(false);
  });

  it("validates bounded cursor pagination for the audit", () => {
    expect(ReadAppointmentPaymentAuditQuerySchema.parse({})).toEqual({ limit: 25 });
    expect(ReadAppointmentPaymentAuditQuerySchema.parse({ limit: "100", cursor: "42" })).toEqual({ limit: 100, cursor: 42 });
    expect(ReadAppointmentPaymentAuditQuerySchema.safeParse({ limit: "101" }).success).toBe(false);
    expect(ReadAppointmentPaymentAuditQuerySchema.safeParse({ cursor: "0" }).success).toBe(false);
  });
});
