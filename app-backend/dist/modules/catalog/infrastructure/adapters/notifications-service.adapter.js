"use strict";
/// ARCHIVO: src/modules/catalog/infrastructure/adapters/notifications-service.adapter.ts
/// Adaptador de notificaciones de Catalog que delega en NotificationService.
Object.defineProperty(exports, "__esModule", { value: true });
exports.NotificationsServiceAdapter = void 0;
const notifications_service_1 = require("../../../../src/modules/notifications/notifications.service");
class NotificationsServiceAdapter {
    async notifySpecialtyRequested(professionalId) {
        await notifications_service_1.NotificationService.notifySpecialtyRequested(professionalId);
    }
    async notifySpecialtyApproved(professionalId) {
        await notifications_service_1.NotificationService.notifySpecialtyApproved(professionalId);
    }
    async notifySpecialtyRejected(professionalId) {
        await notifications_service_1.NotificationService.notifySpecialtyRejected(professionalId);
    }
    async notifyProfileSuspended(professionalId) {
        await notifications_service_1.NotificationService.notifyProfileSuspended(professionalId);
    }
}
exports.NotificationsServiceAdapter = NotificationsServiceAdapter;
