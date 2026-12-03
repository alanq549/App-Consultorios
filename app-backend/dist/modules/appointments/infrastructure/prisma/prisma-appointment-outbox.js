"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaAppointmentOutbox = void 0;
const prisma_transaction_context_1 = require("../../../../src/shared/database/prisma-transaction-context");
class PrismaAppointmentOutbox {
    async enqueueCreated(event, tx) {
        const db = (0, prisma_transaction_context_1.extractPrismaClientFromContext)(tx);
        const appointment = await db.appointment.findUnique({
            where: { id: event.appointmentId },
            select: { lifecycleVersion: true, tenantIdSnapshot: true },
        });
        if (!appointment)
            throw new Error("AppointmentOutbox requiere una cita persistida en la transacción.");
        return this.enqueue({
            aggregateId: event.appointmentId,
            aggregateVersion: appointment.lifecycleVersion,
            eventOrdinal: 0,
            eventType: "APPOINTMENT_CREATED",
            payload: { ...event, eventVersion: 2, audienceScope: appointment.tenantIdSnapshot === null ? "PERSONAL" : "TENANT", tenantIdSnapshot: appointment.tenantIdSnapshot },
        }, tx);
    }
    async enqueue(event, tx) {
        const db = (0, prisma_transaction_context_1.extractPrismaClientFromContext)(tx);
        const appointment = await db.appointment.findUnique({ where: { id: event.aggregateId }, select: { tenantIdSnapshot: true } });
        if (!appointment)
            throw new Error("AppointmentOutbox requiere el snapshot persistido de tenant.");
        const payload = {
            ...event.payload,
            eventVersion: 2,
            audienceScope: appointment.tenantIdSnapshot === null ? "PERSONAL" : "TENANT",
            tenantIdSnapshot: appointment.tenantIdSnapshot,
        };
        await db.appointmentOutboxEvent.create({
            data: {
                aggregateId: event.aggregateId,
                aggregateVersion: event.aggregateVersion,
                eventOrdinal: event.eventOrdinal,
                eventType: event.eventType,
                payload: payload,
            },
        });
    }
}
exports.PrismaAppointmentOutbox = PrismaAppointmentOutbox;
