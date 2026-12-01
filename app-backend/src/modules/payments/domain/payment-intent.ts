import {
  CollectionPolicySnapshot,
  CollectionPolicyType,
  PayeeScope,
  PaymentIntentEligibilityStatus,
  PaymentProviderType,
  SUPPORTED_PAYMENT_CURRENCIES,
  SupportedPaymentCurrency,
} from "./payment-types";
import {
  InvalidPaymentAmountError,
  PaymentDomainError,
  PaymentIntentReconciliationBlockedError,
  UnsupportedPaymentCurrencyError,
} from "./payment-errors";

/**
 * Expresión regular para Decimal(10,2):
 * - Entre 1 y 8 dígitos enteros más exactamente 2 decimales: 10 dígitos de precisión total.
 * - Rechaza ceros absolutos ('0.00'), números negativos, enteros sin decimales o más de dos decimales.
 */
export const DECIMAL_10_2_REGEX = /^(?:0\.(?:0[1-9]|[1-9]\d)|[1-9]\d{0,7}\.\d{2})$/;

export function isValidDecimal10_2(amount: unknown): amount is string {
  return typeof amount === "string" && DECIMAL_10_2_REGEX.test(amount);
}

export interface ReconcileResolutionProps {
  commandId: string;
  reasonCode: string;
  evidence: string;
  resolvedAt?: Date;
}

export interface CreatePaymentIntentProps {
  id: string;
  appointmentId?: number | null;
  bookingHoldId?: string | null;
  payeeScope: PayeeScope;
  payeeId: number;
  tenantId?: number | null;
  affiliationId?: number | null;
  professionalProfileId: number;
  amount: string;
  currency: string;
  collectionPolicySnapshot: CollectionPolicySnapshot;
  provider: PaymentProviderType;
  merchantConnectionRef: string;
  expiresAt: Date;
  now?: Date;
}

export class PaymentIntent {
  readonly id: string;
  readonly appointmentId: number | null;
  readonly bookingHoldId: string | null;
  readonly payeeScope: PayeeScope;
  readonly payeeId: number;
  readonly tenantId: number | null;
  readonly affiliationId: number | null;
  readonly professionalProfileId: number;
  readonly amount: string;
  readonly currency: SupportedPaymentCurrency;
  readonly collectionPolicySnapshot: Readonly<CollectionPolicySnapshot>;
  readonly provider: PaymentProviderType;
  readonly merchantConnectionRef: string;
  readonly eligibilityStatus: PaymentIntentEligibilityStatus;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly expiresAt: Date;
  readonly version: number;

  constructor(props: {
    id: string;
    appointmentId: number | null;
    bookingHoldId: string | null;
    payeeScope: PayeeScope;
    payeeId: number;
    tenantId: number | null;
    affiliationId: number | null;
    professionalProfileId: number;
    amount: string;
    currency: SupportedPaymentCurrency;
    collectionPolicySnapshot: CollectionPolicySnapshot;
    provider: PaymentProviderType;
    merchantConnectionRef: string;
    eligibilityStatus: PaymentIntentEligibilityStatus;
    createdAt: Date;
    updatedAt: Date;
    expiresAt: Date;
    version: number;
  }) {
    if (!props.id || props.id.trim().length === 0) {
      throw new PaymentDomainError("El identificador del intent no puede estar vacío.");
    }
    if (!isValidDecimal10_2(props.amount)) {
      throw new InvalidPaymentAmountError(String(props.amount));
    }
    const normalizedCurrency = props.currency?.toUpperCase() as SupportedPaymentCurrency;
    if (!SUPPORTED_PAYMENT_CURRENCIES.includes(normalizedCurrency)) {
      throw new UnsupportedPaymentCurrencyError(
        String(props.currency),
        SUPPORTED_PAYMENT_CURRENCIES,
      );
    }
    if (!props.collectionPolicySnapshot || !props.collectionPolicySnapshot.policyType) {
      throw new PaymentDomainError("El snapshot estructurado de política de cobro es obligatorio (D-PAY-13).");
    }
    if (props.collectionPolicySnapshot.policyType === "SHARED_REVENUE") {
      throw new PaymentDomainError("SHARED_REVENUE no está habilitado en el MVP (D-PAY-18).");
    }
    if (
      !props.collectionPolicySnapshot.collectionAccountId ||
      props.collectionPolicySnapshot.collectionAccountId.trim().length === 0
    ) {
      throw new PaymentDomainError("La cuenta receptora (collectionAccountId) es obligatoria en el snapshot de política.");
    }
    if (
      props.collectionPolicySnapshot.effectiveTo &&
      props.collectionPolicySnapshot.effectiveTo.getTime() <
        props.collectionPolicySnapshot.effectiveFrom.getTime()
    ) {
      throw new PaymentDomainError(
        "La fecha de fin de vigencia (effectiveTo) no puede ser anterior al inicio (effectiveFrom) en la política de cobro.",
      );
    }

    const hasAppointment = props.appointmentId !== null && props.appointmentId !== undefined;
    const hasBookingHold = props.bookingHoldId !== null && props.bookingHoldId !== undefined;
    if (hasAppointment === hasBookingHold) {
      throw new PaymentDomainError(
        "El intento de pago debe asociarse exclusivamente a un Appointment o a un BookingHold (XOR).",
      );
    }

    this.id = props.id;
    this.appointmentId = props.appointmentId ?? null;
    this.bookingHoldId = props.bookingHoldId ?? null;
    this.payeeScope = props.payeeScope;
    this.payeeId = props.payeeId;
    this.tenantId = props.tenantId ?? null;
    this.affiliationId = props.affiliationId ?? null;
    this.professionalProfileId = props.professionalProfileId;
    this.amount = props.amount;
    this.currency = normalizedCurrency;
    // Congelamiento profundo inmutable del snapshot de política
    this.collectionPolicySnapshot = Object.freeze({
      ...props.collectionPolicySnapshot,
    });
    this.provider = props.provider;
    this.merchantConnectionRef = props.merchantConnectionRef;
    this.eligibilityStatus = props.eligibilityStatus;
    this.createdAt = props.createdAt;
    this.updatedAt = props.updatedAt;
    this.expiresAt = props.expiresAt;
    this.version = props.version;
  }

  get collectionPolicy(): CollectionPolicyType {
    return this.collectionPolicySnapshot.policyType;
  }

  static create(props: CreatePaymentIntentProps): PaymentIntent {
    const now = props.now ?? new Date();
    if (props.expiresAt.getTime() <= now.getTime()) {
      throw new PaymentDomainError("La fecha de expiración debe ser posterior a la fecha de creación.");
    }

    const normalizedCurrency = props.currency?.toUpperCase() as SupportedPaymentCurrency;
    if (!SUPPORTED_PAYMENT_CURRENCIES.includes(normalizedCurrency)) {
      throw new UnsupportedPaymentCurrencyError(
        String(props.currency),
        SUPPORTED_PAYMENT_CURRENCIES,
      );
    }

    return new PaymentIntent({
      id: props.id,
      appointmentId: props.appointmentId ?? null,
      bookingHoldId: props.bookingHoldId ?? null,
      payeeScope: props.payeeScope,
      payeeId: props.payeeId,
      tenantId: props.tenantId ?? null,
      affiliationId: props.affiliationId ?? null,
      professionalProfileId: props.professionalProfileId,
      amount: props.amount,
      currency: normalizedCurrency,
      collectionPolicySnapshot: props.collectionPolicySnapshot,
      provider: props.provider,
      merchantConnectionRef: props.merchantConnectionRef,
      eligibilityStatus: "OPEN",
      createdAt: now,
      updatedAt: now,
      expiresAt: props.expiresAt,
      version: 1,
    });
  }

  isOpen(): boolean {
    return this.eligibilityStatus === "OPEN";
  }

  requiresReconciliation(): boolean {
    return this.eligibilityStatus === "RECONCILIATION_REQUIRED";
  }

  isResolved(): boolean {
    return this.eligibilityStatus === "RESOLVED";
  }

  isExpired(referenceDate: Date = new Date()): boolean {
    return this.expiresAt.getTime() <= referenceDate.getTime();
  }

  markReconciliationRequired(now: Date = new Date()): PaymentIntent {
    return new PaymentIntent({
      ...this,
      eligibilityStatus: "RECONCILIATION_REQUIRED",
      updatedAt: now,
      version: this.version + 1,
    });
  }

  markResolved(now: Date = new Date()): PaymentIntent {
    if (this.requiresReconciliation()) {
      throw new PaymentIntentReconciliationBlockedError(this.id);
    }
    return new PaymentIntent({
      ...this,
      eligibilityStatus: "RESOLVED",
      updatedAt: now,
      version: this.version + 1,
    });
  }

  /**
   * Transición explícita desde RECONCILIATION_REQUIRED hacia RESOLVED.
   * Exige commandId, reasonCode y evidencia operativa documentada.
   */
  resolveFromReconciliation(props: ReconcileResolutionProps): PaymentIntent {
    if (!this.requiresReconciliation()) {
      throw new PaymentDomainError(
        `El intent ${this.id} no se encuentra en RECONCILIATION_REQUIRED (estado actual: ${this.eligibilityStatus}).`,
      );
    }
    if (!props.commandId || props.commandId.trim().length === 0) {
      throw new PaymentDomainError("El commandId es obligatorio para resolver desde conciliación.");
    }
    if (!props.reasonCode || props.reasonCode.trim().length === 0) {
      throw new PaymentDomainError("El reasonCode es obligatorio para resolver desde conciliación.");
    }
    if (!props.evidence || props.evidence.trim().length === 0) {
      throw new PaymentDomainError("La evidencia operativa es obligatoria para resolver desde conciliación.");
    }

    const now = props.resolvedAt ?? new Date();
    return new PaymentIntent({
      ...this,
      eligibilityStatus: "RESOLVED",
      updatedAt: now,
      version: this.version + 1,
    });
  }
}
