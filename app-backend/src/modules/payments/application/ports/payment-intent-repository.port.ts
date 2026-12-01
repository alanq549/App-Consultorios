import type { TransactionContext } from "@/shared/types/transaction-context";
import { PaymentIntent } from "../../domain/payment-intent";
import { PaymentIntentEligibilityStatus } from "../../domain/payment-types";

export interface BaseUpdateIntentStatusInput {
  intentId: string;
  expectedVersion: number;
  commandId: string;
  reasonCode: string;
}

/**
 * Entrada discriminada para el Compare-And-Set de PaymentIntent:
 * - Si transiciona desde RECONCILIATION_REQUIRED a RESOLVED, la evidencia operativa es obligatoria (string no vacío).
 * - Para transiciones regulares (ej. OPEN -> RESOLVED o OPEN -> RECONCILIATION_REQUIRED), la evidencia es opcional.
 */
export type UpdateIntentStatusInput =
  | (BaseUpdateIntentStatusInput & {
      expectedStatus?: "OPEN";
      newStatus: "RECONCILIATION_REQUIRED" | "RESOLVED";
      evidence?: string | null;
    })
  | (BaseUpdateIntentStatusInput & {
      expectedStatus: "RECONCILIATION_REQUIRED";
      newStatus: "RESOLVED";
      evidence: string; // Obligatoria y no nula para resolver desde conciliación
    });

/**
 * Validación runtime requerida para el adaptador de persistencia CAS:
 * Verifica que cuando la transición proviene de RECONCILIATION_REQUIRED hacia RESOLVED,
 * la evidencia exista y su contenido trim no esté vacío.
 */
export function validateUpdateIntentStatusInput(input: UpdateIntentStatusInput): void {
  if (input.expectedStatus === "RECONCILIATION_REQUIRED") {
    if (!input.evidence || typeof input.evidence !== "string" || input.evidence.trim().length === 0) {
      throw new Error(
        "La evidencia operativa es obligatoria y no puede estar vacía al resolver un PaymentIntent desde RECONCILIATION_REQUIRED",
      );
    }
  }
}

export interface PaymentIntentCommandRecord {
  commandId: string;
  intentId: string;
  newStatus: PaymentIntentEligibilityStatus;
  reasonCode: string;
  evidence: string | null;
  occurredAt: Date;
}

export interface PaymentIntentRepositoryPort {
  saveIntent(intent: PaymentIntent, tx?: TransactionContext): Promise<void>;

  findIntentById(intentId: string, tx?: TransactionContext): Promise<PaymentIntent | null>;

  findActiveIntentByAppointmentId(
    appointmentId: number,
    tx?: TransactionContext,
  ): Promise<PaymentIntent | null>;

  findActiveIntentByBookingHoldId(
    bookingHoldId: string,
    tx?: TransactionContext,
  ): Promise<PaymentIntent | null>;

  updateIntentStatusWithCas(
    input: UpdateIntentStatusInput,
    tx?: TransactionContext,
  ): Promise<boolean>;

  findCommand(
    intentId: string,
    commandId: string,
    tx?: TransactionContext,
  ): Promise<PaymentIntentCommandRecord | null>;
}
