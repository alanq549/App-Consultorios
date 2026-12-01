import type { TransactionContext } from "@/shared/types/transaction-context";
import { PaymentAttempt } from "../../domain/payment-attempt";
import { PaymentAttemptStatus } from "../../domain/payment-types";

export interface PaymentAttemptRepositoryPort {
  saveAttempt(attempt: PaymentAttempt, tx?: TransactionContext): Promise<void>;

  findAttemptById(attemptId: string, tx?: TransactionContext): Promise<PaymentAttempt | null>;

  findAttemptByIdempotencyKey(
    key: string,
    tx?: TransactionContext,
  ): Promise<PaymentAttempt | null>;

  findLatestAttemptByIntentId(
    intentId: string,
    tx?: TransactionContext,
  ): Promise<PaymentAttempt | null>;

  updateAttemptStatus(
    attemptId: string,
    status: PaymentAttemptStatus,
    details?: Partial<PaymentAttempt>,
    tx?: TransactionContext,
  ): Promise<void>;
}
