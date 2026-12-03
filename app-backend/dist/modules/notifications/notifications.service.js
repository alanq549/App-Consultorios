"use strict";
// notifications.service.ts
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.NotificationService = exports.LEGACY_FALSE_EMAIL_OPTOUT_TYPES = void 0;
const prisma_1 = __importDefault(require("../../src/shared/database/prisma"));
const client_1 = require("@prisma/client");
const AppError_1 = require("../../src/shared/errors/AppError");
const prisma_transaction_context_1 = require("../../src/shared/database/prisma-transaction-context");
/** Review solicitations/alerts are optional. Booking, welcome and account/system notices are operational. */
exports.LEGACY_FALSE_EMAIL_OPTOUT_TYPES = [client_1.NotificationType.REVIEW_REQUEST];
function tenantWhere(tenantId) {
    return tenantId === null
        ? { tenantIdSnapshot: null }
        : { OR: [{ tenantIdSnapshot: null }, { tenantIdSnapshot: tenantId }] };
}
async function assertTenantAuthorization(userId, tenantId) {
    if (tenantId === null)
        return;
    const membership = await prisma_1.default.tenantMembership.findUnique({
        where: { userId_tenantId: { userId, tenantId } },
        select: { status: true, tenant: { select: { status: true } } },
    });
    if (membership?.status !== "ACTIVE" || membership.tenant.status !== "ACTIVE") {
        throw new AppError_1.AppError("Tenant context unavailable or access denied", 403, "TENANT_CONTEXT_UNAVAILABLE");
    }
}
class NotificationService {
    static async applyLegacyEmailOptOut(userId, txContext, types = exports.LEGACY_FALSE_EMAIL_OPTOUT_TYPES) {
        const db = (0, prisma_transaction_context_1.extractPrismaClientFromContext)(txContext);
        return Promise.all(types.map(type => db.notificationPreference.upsert({
            where: { userId_channel_type: { userId, channel: "EMAIL", type } },
            create: { userId, channel: "EMAIL", type, enabled: false },
            update: { enabled: false },
        })));
    }
    static async getEmailPreferences(userId) {
        return prisma_1.default.notificationPreference.findMany({ where: { userId, channel: "EMAIL" }, orderBy: { type: "asc" } });
    }
    static async setEmailPreference(userId, type, enabled, consent) {
        if (enabled && !consent)
            throw new AppError_1.AppError("Email consent is required", 400, "EMAIL_CONSENT_REQUIRED");
        return prisma_1.default.notificationPreference.upsert({
            where: { userId_channel_type: { userId, channel: "EMAIL", type } },
            create: { userId, channel: "EMAIL", type, enabled, consentAt: enabled ? new Date() : null },
            update: { enabled, ...(enabled ? { consentAt: new Date() } : {}) },
        });
    }
    static async redriveProducerEvent(eventId, actorRef, reasonCode, reasonText) {
        await prisma_1.default.$transaction(async (tx) => {
            const event = await tx.notificationProducerEvent.findUnique({ where: { eventId }, select: { id: true, status: true, generation: true } });
            if (!event || event.status !== "DEAD")
                throw new AppError_1.AppError("Notification event is not in DLQ", 409, "NOTIFICATION_EVENT_NOT_DEAD");
            const generation = event.generation + 1;
            const changed = await tx.notificationProducerEvent.updateMany({ where: { id: event.id, status: "DEAD", generation: event.generation }, data: { status: "PENDING", attemptCount: 0, generation, nextAttemptAt: new Date(), deadLetterAt: null, lastErrorCode: null } });
            if (changed.count !== 1)
                throw new AppError_1.AppError("Notification event redrive conflict", 409, "NOTIFICATION_REDRIVE_CONFLICT");
            await tx.notificationRedriveAudit.create({ data: { targetType: "PRODUCER_EVENT", targetId: eventId, generation, actorRef, reasonCode, reasonText } });
        });
    }
    static async redriveDelivery(deliveryId, actorRef, reasonCode, reasonText) {
        await prisma_1.default.$transaction(async (tx) => {
            const delivery = await tx.notificationDelivery.findUnique({ where: { id: deliveryId }, select: { status: true, generation: true } });
            if (!delivery || delivery.status !== "DEAD")
                throw new AppError_1.AppError("Notification delivery is not in DLQ", 409, "NOTIFICATION_DELIVERY_NOT_DEAD");
            const generation = delivery.generation + 1;
            const changed = await tx.notificationDelivery.updateMany({ where: { id: deliveryId, status: "DEAD", generation: delivery.generation }, data: { status: "PENDING", attemptCount: 0, generation, nextAttemptAt: new Date(), deliveredAt: null, leaseToken: null, leaseUntil: null, lastErrorCode: null } });
            if (changed.count !== 1)
                throw new AppError_1.AppError("Notification delivery redrive conflict", 409, "NOTIFICATION_REDRIVE_CONFLICT");
            await tx.notificationRedriveAudit.create({ data: { targetType: "EMAIL_DELIVERY", targetId: String(deliveryId), generation, actorRef, reasonCode, reasonText } });
        });
    }
    static async createNotification(userId, type, title, message, appointmentId, txContext) {
        const db = (0, prisma_transaction_context_1.extractPrismaClientFromContext)(txContext);
        const appointment = appointmentId === undefined
            ? null
            : await db.appointment.findUnique({ where: { id: appointmentId }, select: { tenantIdSnapshot: true } });
        if (appointmentId !== undefined && !appointment)
            throw new AppError_1.AppError("Appointment snapshot unavailable for notification", 409, "NOTIFICATION_AUDIENCE_UNAVAILABLE");
        return db.notificationProducerEvent.create({
            data: {
                eventType: "NOTIFICATION_REQUESTED",
                eventVersion: 2,
                audienceScope: appointment?.tenantIdSnapshot === null || appointment === null ? "PERSONAL" : "TENANT",
                tenantIdSnapshot: appointment?.tenantIdSnapshot ?? null,
                payload: { recipientUserId: userId, appointmentId: appointmentId ?? null, type, title, message },
            },
        });
    }
    // Bienvenida
    static async notifyWelcome(userId, tx) {
        return this.createNotification(userId, client_1.NotificationType.WELCOME, "Bienvenido!", "Gracias por unirte a nuestra plataforma", undefined, tx);
    }
    // Nueva cita
    static async notifyAppointmentCreated(clientId, professionalId, appointmentId) {
        await this.createNotification(clientId, client_1.NotificationType.APPOINTMENT_CREATED, "Cita creada", "Tu cita ha sido registrada", appointmentId);
        await this.createNotification(professionalId, client_1.NotificationType.APPOINTMENT_CREATED, "Nueva cita", "Tienes una nueva cita agendada", appointmentId);
    }
    // Cambio de estado
    static async notifyAppointmentStatus(userId, appointmentId, status) {
        return this.createNotification(userId, client_1.NotificationType.APPOINTMENT_STATUS_CHANGED, "Estado de cita actualizado", `Tu cita ahora está ${status}`, appointmentId);
    }
    // Review
    static async notifyReviewRequest(clientId, appointmentId) {
        return this.createNotification(clientId, client_1.NotificationType.REVIEW_REQUEST, "Deja tu review", "Tu cita terminó, cuéntanos cómo fue", appointmentId);
    }
    static async notifyReview(professionalId, appointmentId, tx) {
        return this.createNotification(professionalId, client_1.NotificationType.REVIEW_REQUEST, "¡Te dejaron una reseña!", "Un cliente valoró tu servicio.", appointmentId, tx);
    }
    static async notifyAppointmentConfirmed(clientUserId, professionalUserId, appointmentId) {
        await this.createNotification(clientUserId, client_1.NotificationType.APPOINTMENT_CONFIRMED, "Cita confirmada", "Tu cita ha sido confirmada por el profesional", appointmentId);
        await this.createNotification(professionalUserId, client_1.NotificationType.APPOINTMENT_CONFIRMED, "Cita confirmada", "Has confirmado la cita exitosamente", appointmentId);
    }
    static async notifyAppointmentCancelled(clientUserId, professionalUserId, appointmentId, cancelledBy) {
        const reason = cancelledBy === "SYSTEM"
            ? "La cita fue cancelada automáticamente por no confirmarse a tiempo"
            : cancelledBy === "CLIENT"
                ? "La cita fue cancelada por el cliente"
                : "La cita fue cancelada por el profesional";
        await this.createNotification(clientUserId, client_1.NotificationType.APPOINTMENT_CANCELLED, "Cita cancelada", reason, appointmentId);
        await this.createNotification(professionalUserId, client_1.NotificationType.APPOINTMENT_CANCELLED, "Cita cancelada", cancelledBy === "CLIENT"
            ? "La cita fue cancelada por el cliente"
            : cancelledBy === "SYSTEM"
                ? "La cita fue cancelada automáticamente"
                : "La cita fue cancelada por ti", appointmentId);
    }
    static async notifyAppointmentCompleted(clientUserId, professionalUserId, appointmentId) {
        await this.createNotification(clientUserId, client_1.NotificationType.APPOINTMENT_COMPLETED, "Cita completada", "Tu cita ha finalizado. Déjanos tu opinión.", appointmentId);
        await this.createNotification(professionalUserId, client_1.NotificationType.APPOINTMENT_COMPLETED, "La cita fue marcada como completada", "La cita fue marcada como completada", appointmentId);
    }
    /// notificaciones para el status del perfil professional
    static async notifyProfileSubmitted(userId) {
        return this.createNotification(userId, client_1.NotificationType.SYSTEM, "Perfil enviado", "Tu perfil profesional está siendo revisado por el equipo");
    }
    static async notifyProfileApproved(userId, tx) {
        return this.createNotification(userId, client_1.NotificationType.SYSTEM, "Perfil aprobado", "Tu perfil profesional ha sido aprobado. Ya puedes recibir citas.", undefined, tx);
    }
    static async notifyProfileRejected(userId, tx) {
        return this.createNotification(userId, client_1.NotificationType.SYSTEM, "Perfil rechazado", "Tu perfil fue rechazado. Revisa la información y vuelve a enviarlo.", undefined, tx);
    }
    static async notifyProfileSuspended(userId, tx) {
        return this.createNotification(userId, client_1.NotificationType.SYSTEM, "Perfil suspendido", "Tu perfil ha sido suspendido. Contacta con el equipo de soporte para más información.", undefined, tx);
    }
    static async notifySpecialtyRequested(userId, tx) {
        return this.createNotification(userId, client_1.NotificationType.SYSTEM, "Solicitud de especialidad enviada", "Tu solicitud de especialidad ha sido enviada. Será revisada por el equipo.", undefined, tx);
    }
    static async notifySpecialtyApproved(userId, tx) {
        return this.createNotification(userId, client_1.NotificationType.SYSTEM, "Especialidad aprobada", "Tu especialidad ha sido aprobada. Ya puedes ofrecerla.", undefined, tx);
    }
    static async notifySpecialtyRejected(userId, tx) {
        return this.createNotification(userId, client_1.NotificationType.SYSTEM, "Especialidad rechazada", "Tu especialidad fue rechazada. Revisa la información y vuelve a enviarla.", undefined, tx);
    }
    static async notifySpecialtySuspended(userId, tx) {
        return this.createNotification(userId, client_1.NotificationType.SYSTEM, "Especialidad suspendida", "Tu especialidad ha sido suspendida. Contacta con el equipo de soporte para más información.", undefined, tx);
    }
    // Obtener notificaciones
    static async getUserNotifications(userId, take = 100, cursor, tenantId = null) {
        await assertTenantAuthorization(userId, tenantId);
        return prisma_1.default.notification.findMany({
            where: { userId, ...tenantWhere(tenantId), ...(cursor ? { AND: [{ OR: [{ createdAt: { lt: cursor.createdAt } }, { createdAt: cursor.createdAt, id: { lt: cursor.id } }] }] } : {}) },
            take,
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        });
    }
    static async markAsRead(notificationId, userId, tenantId = null) {
        await assertTenantAuthorization(userId, tenantId);
        const result = await prisma_1.default.notification.updateMany({
            where: { id: notificationId, userId, ...tenantWhere(tenantId) },
            data: { isRead: true },
        });
        if (result.count === 0)
            return null;
        return prisma_1.default.notification.findFirst({ where: { id: notificationId, userId, ...tenantWhere(tenantId) } });
    }
    static async markAllAsRead(userId, tenantId = null) {
        await assertTenantAuthorization(userId, tenantId);
        return prisma_1.default.notification.updateMany({
            where: { userId, isRead: false, ...tenantWhere(tenantId) },
            data: { isRead: true },
        });
    }
}
exports.NotificationService = NotificationService;
