import type { TransactionContext } from "@/shared/types/transaction-context";

export interface NotificationEventPublisherPort {
  notifyWelcome(userId: number, tx: TransactionContext): Promise<unknown>;
  notifyReview(userId: number, appointmentId: number, tx: TransactionContext): Promise<unknown>;
  notifyProfileApproved(userId: number, tx: TransactionContext): Promise<unknown>;
  notifyProfileRejected(userId: number, tx: TransactionContext): Promise<unknown>;
  notifyProfileSuspended(userId: number, tx: TransactionContext): Promise<unknown>;
  notifySpecialtyRequested(userId: number, tx: TransactionContext): Promise<unknown>;
  notifySpecialtyApproved(userId: number, tx: TransactionContext): Promise<unknown>;
  notifySpecialtyRejected(userId: number, tx: TransactionContext): Promise<unknown>;
  notifySpecialtySuspended(userId: number, tx: TransactionContext): Promise<unknown>;
}
