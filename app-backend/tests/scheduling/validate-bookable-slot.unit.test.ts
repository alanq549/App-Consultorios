import { describe, expect, it, vi } from "vitest";
import type { ActiveAppointmentReader } from "@/modules/scheduling/application/ports/active-appointment-reader.port";
import type { ScheduleReader } from "@/modules/scheduling/application/ports/schedule-reader.port";
import type { TransactionContext } from "@/shared/types/transaction-context";
import { parseCivilDate } from "@/shared/time/zoned-datetime";
import {
  BookableSlotRejectedError,
  ValidateBookableSlotUseCase,
} from "@/modules/scheduling";

const tx = {} as TransactionContext;
const slot = {
  professionalProfileId: 12,
  civilDate: parseCivilDate("2027-01-04"),
  appointmentDate: new Date("2027-01-04T00:00:00.000Z"),
  timeZone: "UTC",
  startMin: 600,
  startsAt: new Date("2027-01-04T10:00:00.000Z"),
  endsAt: new Date("2027-01-04T10:30:00.000Z"),
};

function setup(occupied: any[] = []) {
  const schedules: ScheduleReader = {
    listActiveBlocks: vi.fn().mockResolvedValue([
      {
        id: 1,
        profileId: 12,
        dayOfWeek: 1,
        startMin: 540,
        endMin: 720,
        isActive: true,
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
        updatedAt: new Date("2026-01-01T00:00:00.000Z"),
      },
    ]),
  };
  const appointments: ActiveAppointmentReader = {
    listFutureActiveByProfile: vi.fn(),
    listOccupiedByProfileWindow: vi.fn().mockResolvedValue(occupied),
  };
  return {
    useCase: new ValidateBookableSlotUseCase(schedules, appointments),
    schedules,
    appointments,
  };
}

describe("ValidateBookableSlotUseCase", () => {
  it("lee agenda y citas con el contexto transaccional del caller", async () => {
    const { useCase, schedules, appointments } = setup();
    await useCase.validate(slot, tx);
    expect(schedules.listActiveBlocks).toHaveBeenCalledWith(12, tx);
    expect(appointments.listOccupiedByProfileWindow).toHaveBeenCalledWith(
      12,
      new Date("2027-01-03T00:00:00.000Z"),
      new Date("2027-01-05T00:00:00.000Z"),
      tx,
    );
  });

  it("rechaza slots fuera del horario publicado", async () => {
    const { useCase, appointments } = setup();
    await expect(useCase.validate({
      ...slot,
      startMin: 720,
      startsAt: new Date("2027-01-04T12:00:00.000Z"),
      endsAt: new Date("2027-01-04T12:30:00.000Z"),
    }, tx)).rejects.toMatchObject({ reason: "OUT_OF_HOURS" } satisfies Partial<BookableSlotRejectedError>);
    expect(appointments.listOccupiedByProfileWindow).not.toHaveBeenCalled();
  });

  it("rechaza una cita activa que se solapa por instantes", async () => {
    const { useCase } = setup([{
      id: 5,
      date: new Date("2027-01-04T00:00:00.000Z"),
      startMin: 615,
      endMin: 645,
      startsAt: new Date("2027-01-04T10:15:00.000Z"),
      endsAt: new Date("2027-01-04T10:45:00.000Z"),
      timeZone: "UTC",
    }]);
    await expect(useCase.validate(slot, tx)).rejects.toMatchObject({
      reason: "OCCUPIED",
    } satisfies Partial<BookableSlotRejectedError>);
  });
});
