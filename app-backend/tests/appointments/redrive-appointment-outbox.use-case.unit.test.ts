import { describe, expect, it, vi } from "vitest";
import { RedriveAppointmentOutboxUseCase } from "@/modules/appointments/application/use-cases/lifecycle/redrive-appointment-outbox.use-case";

describe("RedriveAppointmentOutboxUseCase", () => {
  it("requires authorization before redriving and records the authorized actor", async () => {
    const outbox = { redriveDeadEvent: vi.fn(async () => {}), recordDeadEventDecision: vi.fn(async () => {}) };
    const authorization = { authorize: vi.fn(async (id: number) => {
      if (id !== 9) throw new Error("FORBIDDEN");
      return { actorRef: "admin:9" };
    }) };
    const useCase = new RedriveAppointmentOutboxUseCase(outbox, authorization);

    await expect(useCase.execute({ actorUserId: 4, eventId: "event-1", reasonCode: "OPS_RETRY" })).rejects.toThrow("FORBIDDEN");
    expect(outbox.redriveDeadEvent).not.toHaveBeenCalled();

    await useCase.execute({ actorUserId: 9, eventId: "event-1", reasonCode: "OPS_RETRY", reasonText: "Reviewed" });
    expect(outbox.redriveDeadEvent).toHaveBeenCalledWith("event-1", {
      actorRef: "admin:9",
      reasonCode: "OPS_RETRY",
      reasonText: "Reviewed",
    });
  });

  it("records KEEP_DEAD/REQUEST_POLICY_CHANGE as an authorized audit decision", async () => {
    const outbox = { redriveDeadEvent: vi.fn(async () => {}), recordDeadEventDecision: vi.fn(async () => {}) };
    const authorization = { authorize: async () => ({ actorRef: "admin:9" }) };
    const useCase = new RedriveAppointmentOutboxUseCase(outbox, authorization);
    await useCase.recordDeadEventDecision({
      actorUserId: 9,
      eventId: "event-2",
      action: "REQUEST_POLICY_CHANGE",
      reasonCode: "NEEDS_REVIEW",
    });
    expect(outbox.recordDeadEventDecision).toHaveBeenCalledWith("event-2", "REQUEST_POLICY_CHANGE", {
      actorRef: "admin:9",
      reasonCode: "NEEDS_REVIEW",
      reasonText: undefined,
    });
  });
});
