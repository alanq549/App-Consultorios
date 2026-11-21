"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaOutboxNotificationConsumer = void 0;
const client_1 = require("@prisma/client");
const prisma_transaction_context_1 = require("../../../../src/shared/database/prisma-transaction-context");
function readPayload(event) {
    const payload = event.payload;
    if (!Number.isSafeInteger(payload.appointmentId) ||
        !Number.isSafeInteger(payload.professionalUserId) ||
        !(payload.clientUserId === null || Number.isSafeInteger(payload.clientUserId)))
        throw new Error("INVALID_APPOINTMENT_OUTBOX_PAYLOAD");
    return payload;
}
class PrismaOutboxNotificationConsumer {
    async consume(event, txContext) {
        if (event.eventType !== "APPOINTMENT_CREATED" && event.eventType !== "APPOINTMENT_STATUS_CHANGED")
            return;
        const payload = readPayload(event);
        const notifications = [];
        const add = (userId, type, title, message) => {
            if (userId !== null)
                notifications.push({ userId, appointmentId: payload.appointmentId, type, title, message, isRead: false, sourceEventId: event.eventId });
        };
        if (event.eventType === "APPOINTMENT_CREATED") {
            add(payload.clientUserId, client_1.NotificationType.APPOINTMENT_CREATED, "Cita creada", "Tu cita ha sido registrada");
            add(payload.professionalUserId, client_1.NotificationType.APPOINTMENT_CREATED, "Nueva cita", "Tienes una nueva cita agendada");
        }
        else if (payload.toStatus === "CONFIRMED") {
            add(payload.clientUserId, client_1.NotificationType.APPOINTMENT_CONFIRMED, "Cita confirmada", "Tu cita ha sido confirmada por el profesional");
            add(payload.professionalUserId, client_1.NotificationType.APPOINTMENT_CONFIRMED, "Cita confirmada", "Has confirmado la cita exitosamente");
        }
        else if (payload.toStatus === "COMPLETED") {
            add(payload.clientUserId, client_1.NotificationType.APPOINTMENT_COMPLETED, "Cita completada", "Tu cita ha finalizado. Déjanos tu opinión.");
            add(payload.professionalUserId, client_1.NotificationType.APPOINTMENT_COMPLETED, "La cita fue marcada como completada", "La cita fue marcada como completada");
        }
        else if (payload.toStatus === "CANCELLED") {
            const by = payload.cancelledBy ?? "SYSTEM";
            const clientMessage = by === "SYSTEM"
                ? "La cita fue cancelada automáticamente por no confirmarse a tiempo"
                : by === "CLIENT" ? "La cita fue cancelada por el cliente" : "La cita fue cancelada por el profesional";
            const professionalMessage = by === "CLIENT"
                ? "La cita fue cancelada por el cliente"
                : by === "SYSTEM" ? "La cita fue cancelada automáticamente" : "La cita fue cancelada por ti";
            add(payload.clientUserId, client_1.NotificationType.APPOINTMENT_CANCELLED, "Cita cancelada", clientMessage);
            add(payload.professionalUserId, client_1.NotificationType.APPOINTMENT_CANCELLED, "Cita cancelada", professionalMessage);
        }
        else {
            throw new Error("INVALID_APPOINTMENT_STATUS_OUTBOX_PAYLOAD");
        }
        const db = (0, prisma_transaction_context_1.extractPrismaClientFromContext)(txContext);
        if (notifications.length)
            await db.notification.createMany({ data: notifications, skipDuplicates: true });
    }
}
exports.PrismaOutboxNotificationConsumer = PrismaOutboxNotificationConsumer;
