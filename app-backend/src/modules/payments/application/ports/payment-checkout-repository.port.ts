import type { TransactionContext } from "@/shared/types/transaction-context";
import type { PaymentAttempt } from "../../domain/payment-attempt";
import type { PaymentIntent } from "../../domain/payment-intent";
import type { PaymentAttemptStatus, PaymentIntentEligibilityStatus } from "../../domain/payment-types";

export interface ExistingBookingHoldCheckout {
  intentId: string;
  eligibilityStatus: PaymentIntentEligibilityStatus;
  attemptId: string;
  attemptStatus: PaymentAttemptStatus;
  preferenceId: string | null;
  checkoutUrl: string | null;
}

export interface PaymentCheckoutRepositoryPort {
  findLatestForBookingHold(
    bookingHoldId: string,
    tx?: TransactionContext,
  ): Promise<ExistingBookingHoldCheckout | null>;

  createIntentWithAttempt(
    intent: PaymentIntent,
    attempt: PaymentAttempt,
    tx: TransactionContext,
  ): Promise<void>;

  createAttempt(attempt: PaymentAttempt, tx: TransactionContext): Promise<void>;

  markPreferenceCreated(
    attemptId: string,
    preferenceId: string,
    checkoutUrl: string,
    tx?: TransactionContext,
  ): Promise<void>;

  markOutcomeUnknown(
    attemptId: string,
    errorCode: string,
    preferenceId?: string,
    tx?: TransactionContext,
  ): Promise<void>;

  markRejected(attemptId: string, errorCode: string, tx?: TransactionContext): Promise<void>;

  markCancelled(attemptId: string, tx?: TransactionContext): Promise<void>;
}
