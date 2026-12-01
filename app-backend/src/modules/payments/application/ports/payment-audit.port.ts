import type { TransactionContext } from "@/shared/types/transaction-context";

export interface PaymentAuditEvent {
  actor: "USER" | "PROVIDER" | "SYSTEM";
  actorId?: string | number | null;
  action: string;
  intentId: string;
  attemptId?: string | null;
  commandId?: string | null;
  reasonCode: string;
  metadata?: Record<string, unknown>;
  occurredAt: Date;
}

export interface PaymentAuditPort {
  recordAuditEvent(event: PaymentAuditEvent, tx?: TransactionContext): Promise<void>;
}
