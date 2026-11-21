"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaAppointmentOutbox = void 0;
const prisma_transaction_context_1 = require("../../../../src/shared/database/prisma-transaction-context");
class PrismaAppointmentOutbox {
    async enqueueCreated(event, tx) {
        const db = (0, prisma_transaction_context_1.extractPrismaClientFromContext)(tx);
        const appointment = await db.appointment.findUnique({
            where: { id: event.appointmentId },
            select: { lifecycleVersion: true },
        });
        if (!appointment)
            throw new Error("AppointmentOutbox requiere una cita persistida en la transacción.");
        return this.enqueue({
            aggregateId: event.appointmentId,
            aggregateVersion: appointment.lifecycleVersion,
            eventOrdinal: 0,
            eventType: "APPOINTMENT_CREATED",
            payload: event,
        }, tx);
    }
    async enqueue(event, tx) {
        const db = (0, prisma_transaction_context_1.extractPrismaClientFromContext)(tx);
        await db.appointmentOutboxEvent.create({
            data: {
                aggregateId: event.aggregateId,
                aggregateVersion: event.aggregateVersion,
                eventOrdinal: event.eventOrdinal,
                eventType: event.eventType,
                payload: event.payload,
            },
        });
    }
}
exports.PrismaAppointmentOutbox = PrismaAppointmentOutbox;
