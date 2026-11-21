import type { PaymentStatusValue } from "../../domain/appointment-lifecycle-policy";
import type { TransactionContext } from "@/shared/types/transaction-context";

export interface AppointmentPaymentOwnerState {
  payment: PaymentStatusValue;
  professionalOwnerUserId: number;
}

export interface AppointmentPaymentCommandRecord {
  actorRef: string;
  toStatus: PaymentStatusValue;
  reasonCode: string | null;
}

export interface AppointmentPaymentAuditRecord {
  id: number;
  fromStatus: string | null;
  toStatus: string | null;
  actorRef: string;
  reasonCode: string | null;
  occurredAt: Date;
}

export interface AppointmentPaymentRepositoryPort {
  findPaymentOwnerState(appointmentId: number, tx: TransactionContext): Promise<AppointmentPaymentOwnerState | null>;
  findCommand(appointmentId: number, commandId: string, tx: TransactionContext): Promise<AppointmentPaymentCommandRecord | null>;
  compareAndSetPayment(appointmentId: number, from: PaymentStatusValue, to: PaymentStatusValue, tx: TransactionContext): Promise<boolean>;
  appendTransition(input: { appointmentId: number; from: PaymentStatusValue; to: PaymentStatusValue; actorUserId: number; reasonCode: string; commandId: string }, tx: TransactionContext): Promise<void>;
  findProfessionalOwner(appointmentId: number, tx: TransactionContext): Promise<number | null>;
  listTransitions(appointmentId: number, cursor: number | undefined, take: number, tx: TransactionContext): Promise<AppointmentPaymentAuditRecord[]>;
  appendReadAudit(appointmentId: number, actorUserId: number, tx: TransactionContext): Promise<void>;
}
