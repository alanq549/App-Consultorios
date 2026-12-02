import type { TransactionContext } from "@/shared/types/transaction-context";

export interface UnknownCheckoutAttemptSnapshot {
  id: string;
  status: string;
  providerPaymentId: string | null;
  providerPreferenceId: string | null;
  paymentIntentId: string;
  eligibilityStatus: string;
  hold: {
    id: string;
    status: string;
    heldExpiresAt: Date;
    professionalProfileId: number;
    serviceId: number;
  } | null;
}

export interface UnknownCheckoutResolutionRepositoryPort {
  findAttemptForResolution(
    attemptId: string,
    tx: TransactionContext,
  ): Promise<UnknownCheckoutAttemptSnapshot | null>;

  markRejectedAndAudit(
    input: {
      attemptId: string;
      intentId: string;
      actorUserId: number;
      evidence: string;
      retryAllowed: boolean;
    },
    tx: TransactionContext,
  ): Promise<boolean>;
}
