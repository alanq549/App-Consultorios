"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaOutboxNotificationConsumer = void 0;
const client_1 = require("@prisma/client");
const prisma_transaction_context_1 = require("../../../../src/shared/database/prisma-transaction-context");
const notification_email_delivery_enqueuer_1 = require("../prisma/notification-email-delivery-enqueuer");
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
            return "PROCESSED";
        const rawPayload = readPayload(event);
        const db = (0, prisma_transaction_context_1.extractPrismaClientFromContext)(txContext);
        const appointmentSnapshot = await db.appointment.findUnique({
            where: { id: event.aggregateId },
            select: {
                tenantIdSnapshot: true,
                clientProfile: { select: { userId: true } },
                professional: { select: { userId: true } },
            },
        });
        const canEnrich = rawPayload.eventVersion !== 2 || (event.deliveryGeneration ?? 0) > 0;
        const payload = canEnrich && appointmentSnapshot
            ? {
                ...rawPayload,
                clientUserId: appointmentSnapshot.clientProfile?.userId ?? null,
                professionalUserId: appointmentSnapshot.professional.userId,
                eventVersion: 2,
                audienceScope: appointmentSnapshot.tenantIdSnapshot === null ? "PERSONAL" : "TENANT",
                tenantIdSnapshot: appointmentSnapshot.tenantIdSnapshot,
            }
            : rawPayload;
        const snapshotMatches = !!appointmentSnapshot && payload.tenantIdSnapshot === appointmentSnapshot.tenantIdSnapshot;
        const aggregateMatches = payload.appointmentId === event.aggregateId;
        const participantsMatch = !!appointmentSnapshot
            && payload.clientUserId === (appointmentSnapshot.clientProfile?.userId ?? null)
            && payload.professionalUserId === appointmentSnapshot.professional.userId;
        const validScope = payload.audienceScope === "TENANT"
            ? typeof payload.tenantIdSnapshot === "number" && Number.isSafeInteger(payload.tenantIdSnapshot)
            : (payload.audienceScope === "PERSONAL" || payload.audienceScope === "GLOBAL") && payload.tenantIdSnapshot === null;
        const inboxKey = { consumerName: "appointment-notifications-v2", eventId: event.eventId };
        const validEnvelope = snapshotMatches && aggregateMatches && participantsMatch && validScope && payload.eventVersion === 2;
        const recorded = await db.notificationEventInbox.createMany({ data: [{ ...inboxKey, eventType: event.eventType, eventVersion: payload.eventVersion ?? 1, status: validEnvelope ? "PROCESSED" : "QUARANTINED", errorCode: validEnvelope ? null : "LEGACY_OR_INVALID_AUDIENCE", processedAt: validEnvelope ? new Date() : null }], skipDuplicates: true });
        if (recorded.count === 0) {
            const existing = await db.notificationEventInbox.findUnique({ where: { consumerName_eventId: inboxKey } });
            if (existing?.status !== "QUARANTINED")
                return "PROCESSED";
            if (validEnvelope)
                await db.notificationEventInbox.update({ where: { id: existing.id }, data: { status: "PROCESSED", errorCode: null, eventVersion: 2, processedAt: new Date() } });
        }
        if (!validEnvelope) {
            console.error("[Notifications] evento puesto en cuarentena por audiencia inválida", { eventId: event.eventId, eventType: event.eventType });
            return "QUARANTINED";
        }
        const notifications = [];
        const add = (userId, type, title, message) => {
            if (userId !== null)
                notifications.push({ userId, appointmentId: payload.appointmentId, type, title, message, isRead: false, sourceEventId: event.eventId, tenantIdSnapshot: payload.tenantIdSnapshot });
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
        if (notifications.length) {
            await db.notification.createMany({ data: notifications, skipDuplicates: true });
            const persisted = await db.notification.findMany({ where: { sourceEventId: event.eventId }, select: { id: true, userId: true, type: true } });
            for (const row of persisted)
                await (0, notification_email_delivery_enqueuer_1.enqueueApprovedEmailDelivery)(db, { sourceEventId: event.eventId, userId: row.userId, notificationId: row.id, type: row.type });
        }
        return "PROCESSED";
    }
}
exports.PrismaOutboxNotificationConsumer = PrismaOutboxNotificationConsumer;
