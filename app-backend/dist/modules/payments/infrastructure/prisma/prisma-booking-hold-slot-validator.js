"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaBookingHoldSlotValidator = void 0;
const payment_errors_1 = require("../../domain/payment-errors");
const prisma_transaction_context_1 = require("../../../../src/shared/database/prisma-transaction-context");
/**
 * Valida la exclusión real y transaccional contra citas activas y holds existentes:
 * - Citas: SELECT id FROM "Appointment" WHERE professionalProfileId = $1 AND status <> 'CANCELLED' AND startsAt < $3 AND endsAt > $2
 * - Holds: SELECT id FROM "BookingHold" WHERE professionalProfileId = $1 AND status IN ('HELD', 'EXPIRY_PENDING') AND startsAt < $3 AND endsAt > $2
 */
class PrismaBookingHoldSlotValidator {
    async validateSlot(slot, tx) {
        const db = (0, prisma_transaction_context_1.extractPrismaClientFromContext)(tx);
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
            throw new payment_errors_1.BookingHoldSlotOccupiedError(`El horario solicitado se encuentra ocupado por la cita activa #${conflictingAppointment.id}.`);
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
            throw new payment_errors_1.BookingHoldSlotOccupiedError(`El horario solicitado se encuentra retenido por el BookingHold activo ${conflictingHold.id}.`);
        }
    }
}
exports.PrismaBookingHoldSlotValidator = PrismaBookingHoldSlotValidator;
