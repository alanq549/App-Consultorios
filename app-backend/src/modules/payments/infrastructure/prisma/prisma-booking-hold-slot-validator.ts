import type { BookingHoldSlotValidatorPort } from "../../application/ports/booking-hold-slot-validator.port";
import type { BookingHoldSlot } from "../../domain/payment-types";
import { BookingHoldSlotOccupiedError } from "../../domain/payment-errors";
import type { TransactionContext } from "@/shared/types/transaction-context";
import { extractPrismaClientFromContext } from "@/shared/database/prisma-transaction-context";

/**
 * Valida la exclusión real y transaccional contra citas activas y holds existentes:
 * - Citas: SELECT id FROM "Appointment" WHERE professionalProfileId = $1 AND status <> 'CANCELLED' AND startsAt < $3 AND endsAt > $2
 * - Holds: SELECT id FROM "BookingHold" WHERE professionalProfileId = $1 AND status IN ('HELD', 'EXPIRY_PENDING') AND startsAt < $3 AND endsAt > $2
 */
export class PrismaBookingHoldSlotValidator implements BookingHoldSlotValidatorPort {
  async validateSlot(slot: BookingHoldSlot, tx: TransactionContext): Promise<void> {
    const db = extractPrismaClientFromContext(tx);

    // 1. Comprobar citas activas existentes que se solapen
    const conflictingAppointment = await db.appointment.findFirst({
      where: {
        professionalProfileId: slot.professionalProfileId,
        status: { not: "CANCELLED" },
        startsAt: { lt: slot.endsAt },
        endsAt: { gt: slot.startsAt },
      },
      select: { id: true },
    });

    if (conflictingAppointment) {
      throw new BookingHoldSlotOccupiedError(
        `El horario solicitado se encuentra ocupado por la cita activa #${conflictingAppointment.id}.`,
      );
    }

    // 2. Comprobar holds activos que se solapen
    const conflictingHold = await db.bookingHold.findFirst({
      where: {
        professionalProfileId: slot.professionalProfileId,
        status: { in: ["HELD", "EXPIRY_PENDING"] },
        startsAt: { lt: slot.endsAt },
        endsAt: { gt: slot.startsAt },
      },
      select: { id: true },
    });

    if (conflictingHold) {
      throw new BookingHoldSlotOccupiedError(
        `El horario solicitado se encuentra retenido por el BookingHold activo ${conflictingHold.id}.`,
      );
    }
  }
}
