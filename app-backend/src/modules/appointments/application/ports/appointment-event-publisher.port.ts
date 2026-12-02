import type { AppointmentOutboxMessage } from "./appointment-outbox.port";

export interface AppointmentEventEnvelope extends AppointmentOutboxMessage {
  eventId: string;
  createdAt: Date;
  deliveryGeneration?: number;
}

/** Durable external publication; consumers deduplicate with eventId. */
export interface AppointmentEventPublisher {
  publish(event: AppointmentEventEnvelope): Promise<void>;
}
