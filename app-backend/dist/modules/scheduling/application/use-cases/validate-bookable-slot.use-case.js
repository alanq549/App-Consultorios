"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ValidateBookableSlotUseCase = exports.BookableSlotRejectedError = void 0;
const appointment_datetime_1 = require("@/shared/time/appointment-datetime");
const zoned_datetime_1 = require("@/shared/time/zoned-datetime");
const slot_policy_1 = require("../../domain/slot-policy");
class BookableSlotRejectedError extends Error {
    constructor(reason, message) {
        super(message);
        this.reason = reason;
        this.name = "BookableSlotRejectedError";
    }
}
exports.BookableSlotRejectedError = BookableSlotRejectedError;
const MS_PER_DAY = 86400000;
/** Validates the requested slot against the same tx holding profile and service reservation locks. */
class ValidateBookableSlotUseCase {
    constructor(schedules, appointments) {
        this.schedules = schedules;
        this.appointments = appointments;
    }
    async validate(input, tx) {
        const { professionalProfileId, civilDate, appointmentDate, timeZone, startMin, startsAt, endsAt } = input;
        const weekday = (0, zoned_datetime_1.toIsoWeekday)(civilDate);
        const blocks = await this.schedules.listActiveBlocks(professionalProfileId, tx);
        const startTime = startsAt.getTime();
        const endTime = endsAt.getTime();
        const fitsSchedule = blocks
            .filter((block) => block.dayOfWeek === weekday && block.isActive)
            .some((block) => {
            const blockStart = (0, zoned_datetime_1.tryResolveZonedInstant)(civilDate, block.startMin, timeZone);
            const blockEnd = (0, zoned_datetime_1.tryResolveZonedInstant)(civilDate, block.endMin, timeZone);
            return !!blockStart && !!blockEnd
                && (0, slot_policy_1.isBlockAlignedStart)(block.startMin, startMin)
                && startTime >= blockStart.getTime()
                && endTime <= blockEnd.getTime();
        });
        if (!fitsSchedule)
            throw new BookableSlotRejectedError("OUT_OF_HOURS", "Fuera de horario");
        const candidates = await this.appointments.listOccupiedByProfileWindow(professionalProfileId, new Date(appointmentDate.getTime() - MS_PER_DAY), new Date(appointmentDate.getTime() + MS_PER_DAY), tx);
        for (const candidate of candidates) {
            const instants = (0, appointment_datetime_1.tryAppointmentInstants)(candidate);
            if (!instants) {
                throw new BookableSlotRejectedError("OCCUPIED", "Horario ocupado");
            }
            if (instants.startsAt.getTime() < endTime && instants.endsAt.getTime() > startTime) {
                throw new BookableSlotRejectedError("OCCUPIED", "Horario ocupado");
            }
        }
    }
}
exports.ValidateBookableSlotUseCase = ValidateBookableSlotUseCase;
