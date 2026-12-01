import {
  PayeeScope,
  PaymentEnvironment,
  PaymentProviderType,
  SupportedPaymentCurrency,
} from "../../domain/payment-types";
import { isValidDecimal10_2 } from "../../domain/payment-intent";
import { InvalidPaymentAmountError } from "../../domain/payment-errors";

export interface CheckoutSession {
  provider: PaymentProviderType;
  preferenceId: string;
  initPointUrl: string;
  expiresAt: Date;
  externalReference: string;
}

export type CreateCheckoutResult =
  | { status: "CREATED"; session: CheckoutSession }
  | { status: "REJECTED"; errorCode: string; message: string }
  | { status: "OUTCOME_UNKNOWN"; message: string };

export type CancelCheckoutResult =
  | { status: "CANCELLED"; cancelledAt: Date; preferenceId: string }
  | { status: "REJECTED"; errorCode: string; message: string }
  | { status: "OUTCOME_UNKNOWN"; message: string };

export interface CreateCheckoutInput {
  intentId: string;
  attemptId: string;
  amount: string; // Formato estricto Decimal(10,2), ej. '250.00'
  currency: SupportedPaymentCurrency;
  description: string;
  merchantConnectionRef: string;
  externalReference: string;
  expiresAt: Date;
  payerEmail?: string;
  notificationUrl?: string;
  backUrls?: {
    success: string;
    pending: string;
    failure: string;
  };
}

export function validateCheckoutAmount(amount: string): void {
  if (!isValidDecimal10_2(amount)) {
    throw new InvalidPaymentAmountError(amount);
  }
}

export interface ProviderPaymentSnapshot {
  providerPaymentId: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED" | "IN_MEDIATION";
  statusDetail?: string;
  amount: string; // Formato estricto Decimal(10,2), ej. '250.00'
  currency: SupportedPaymentCurrency;
  approvedAt?: Date | null;
  externalReference: string;
  merchantId: string;
  rawPayloadHash: string;
}

export interface ProviderConnectionContext {
  payeeScope?: PayeeScope;
  payeeId?: number;
  environment?: PaymentEnvironment;
}

export interface PaymentProviderPort {
  createCheckout(
    input: CreateCheckoutInput,
    idempotencyKey: string,
    context?: ProviderConnectionContext,
  ): Promise<CreateCheckoutResult>;

  getPayment(
    providerPaymentId: string,
    merchantConnectionRef: string,
    context?: ProviderConnectionContext,
  ): Promise<ProviderPaymentSnapshot>;

  cancelCheckout(
    preferenceId: string,
    merchantConnectionRef: string,
    context?: ProviderConnectionContext,
  ): Promise<CancelCheckoutResult>;
}
