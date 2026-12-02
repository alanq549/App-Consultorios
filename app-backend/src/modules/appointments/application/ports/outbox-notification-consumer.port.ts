import type { TransactionContext } from "@/shared/types/transaction-context";
import type { AppointmentEventEnvelope } from "./appointment-event-publisher.port";

export interface OutboxNotificationConsumer {
  consume(event: AppointmentEventEnvelope, tx: TransactionContext): Promise<"PROCESSED" | "QUARANTINED" | void>;
}
