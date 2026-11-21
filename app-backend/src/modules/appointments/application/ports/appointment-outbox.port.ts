import type { TransactionContext } from "@/shared/types/transaction-context";

export interface AppointmentCreatedEvent {
  appointmentId: number;
  clientUserId: number | null;
  professionalUserId: number;
}

/** Stores a booking event atomically with the appointment and any idempotency state. */
export interface AppointmentOutboxPort {
  enqueueCreated(event: AppointmentCreatedEvent, tx: TransactionContext): Promise<void>;
}
