"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaNotificationEventPublisher = void 0;
const notifications_service_1 = require("../../notifications.service");
/** Notifications-owned adapter implementing the event port used by producer contexts. */
class PrismaNotificationEventPublisher {
    notifyWelcome(userId, tx) { return notifications_service_1.NotificationService.notifyWelcome(userId, tx); }
    notifyReview(userId, appointmentId, tx) { return notifications_service_1.NotificationService.notifyReview(userId, appointmentId, tx); }
    notifyProfileApproved(userId, tx) { return notifications_service_1.NotificationService.notifyProfileApproved(userId, tx); }
    notifyProfileRejected(userId, tx) { return notifications_service_1.NotificationService.notifyProfileRejected(userId, tx); }
    notifyProfileSuspended(userId, tx) { return notifications_service_1.NotificationService.notifyProfileSuspended(userId, tx); }
    notifySpecialtyRequested(userId, tx) { return notifications_service_1.NotificationService.notifySpecialtyRequested(userId, tx); }
    notifySpecialtyApproved(userId, tx) { return notifications_service_1.NotificationService.notifySpecialtyApproved(userId, tx); }
    notifySpecialtyRejected(userId, tx) { return notifications_service_1.NotificationService.notifySpecialtyRejected(userId, tx); }
    notifySpecialtySuspended(userId, tx) { return notifications_service_1.NotificationService.notifySpecialtySuspended(userId, tx); }
}
exports.PrismaNotificationEventPublisher = PrismaNotificationEventPublisher;
