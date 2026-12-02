import type { NotificationEventPublisherPort } from "../../application/ports/notification-event-publisher.port";
import { NotificationService } from "../../notifications.service";
import type { TransactionContext } from "@/shared/types/transaction-context";

/** Notifications-owned adapter implementing the event port used by producer contexts. */
export class PrismaNotificationEventPublisher implements NotificationEventPublisherPort {
  notifyWelcome(userId: number, tx: TransactionContext) { return NotificationService.notifyWelcome(userId, tx); }
  notifyReview(userId: number, appointmentId: number, tx: TransactionContext) { return NotificationService.notifyReview(userId, appointmentId, tx); }
  notifyProfileApproved(userId: number, tx: TransactionContext) { return NotificationService.notifyProfileApproved(userId, tx); }
  notifyProfileRejected(userId: number, tx: TransactionContext) { return NotificationService.notifyProfileRejected(userId, tx); }
  notifyProfileSuspended(userId: number, tx: TransactionContext) { return NotificationService.notifyProfileSuspended(userId, tx); }
  notifySpecialtyRequested(userId: number, tx: TransactionContext) { return NotificationService.notifySpecialtyRequested(userId, tx); }
  notifySpecialtyApproved(userId: number, tx: TransactionContext) { return NotificationService.notifySpecialtyApproved(userId, tx); }
  notifySpecialtyRejected(userId: number, tx: TransactionContext) { return NotificationService.notifySpecialtyRejected(userId, tx); }
  notifySpecialtySuspended(userId: number, tx: TransactionContext) { return NotificationService.notifySpecialtySuspended(userId, tx); }
}
