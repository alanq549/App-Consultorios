import { tryAppointmentInstants } from "@/shared/time/appointment-datetime";
import { toIsoWeekday, tryResolveZonedInstant } from "@/shared/time/zoned-datetime";
import type { TransactionContext } from "@/shared/types/transaction-context";
import { isBlockAlignedStart } from "../../domain/slot-policy";
import type { ActiveAppointmentReader } from "../ports/active-appointment-reader.port";
import type { ScheduleReader } from "../ports/schedule-reader.port";
import type { BookableSlotInput, BookableSlotValidator } from "../ports/bookable-slot-validator.port";

export class BookableSlotRejectedError extends Error {
  constructor(readonly reason: "OUT_OF_HOURS" | "OCCUPIED", message: string) {
    super(message);
    this.name = "BookableSlotRejectedError";
  }
}

const MS_PER_DAY = 86_400_000;

/** Validates the requested slot against the same tx holding profile and service reservation locks. */
export class ValidateBookableSlotUseCase implements BookableSlotValidator {
  constructor(
    private readonly schedules: ScheduleReader,
    private readonly appointments: ActiveAppointmentReader,
  ) {}

  async validate(input: BookableSlotInput, tx: TransactionContext): Promise<void> {
    const { professionalProfileId, civilDate, appointmentDate, timeZone, startMin, startsAt, endsAt } = input;
    const weekday = toIsoWeekday(civilDate);
    const blocks = await this.schedules.listActiveBlocks(professionalProfileId, tx);
    const startTime = startsAt.getTime();
    const endTime = endsAt.getTime();
    const fitsSchedule = blocks
      .filter((block) => block.dayOfWeek === weekday && block.isActive)
      .some((block) => {
        const blockStart = tryResolveZonedInstant(civilDate, block.startMin, timeZone);
        const blockEnd = tryResolveZonedInstant(civilDate, block.endMin, timeZone);
        return !!blockStart && !!blockEnd
          && isBlockAlignedStart(block.startMin, startMin)
          && startTime >= blockStart.getTime()
          && endTime <= blockEnd.getTime();
      });
    if (!fitsSchedule) throw new BookableSlotRejectedError("OUT_OF_HOURS", "Fuera de horario");

    const candidates = await this.appointments.listOccupiedByProfileWindow(
      professionalProfileId,
      new Date(appointmentDate.getTime() - MS_PER_DAY),
      new Date(appointmentDate.getTime() + MS_PER_DAY),
      tx,
    );
    for (const candidate of candidates) {
      const instants = tryAppointmentInstants(candidate);
      if (!instants) {
        throw new BookableSlotRejectedError("OCCUPIED", "Horario ocupado");
      }
      if (instants.startsAt.getTime() < endTime && instants.endsAt.getTime() > startTime) {
        throw new BookableSlotRejectedError("OCCUPIED", "Horario ocupado");
      }
    }
  }
}
