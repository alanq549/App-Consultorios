import type { TransactionContext } from "@/shared/types/transaction-context";

export interface AppointmentCreatedEvent {
  appointmentId: number;
  clientUserId: number | null;
  professionalUserId: number;
}

export interface AppointmentOutboxMessage {
  aggregateId: number;
  aggregateVersion: number;
  eventOrdinal: number;
  eventType: string;
  payload: Record<string, unknown>;
}

/** Stores a booking event atomically with the appointment and any idempotency state. */
export interface AppointmentOutboxPort {
  enqueueCreated(event: AppointmentCreatedEvent, tx: TransactionContext): Promise<void>;
  enqueue(event: AppointmentOutboxMessage, tx: TransactionContext): Promise<void>;
}
