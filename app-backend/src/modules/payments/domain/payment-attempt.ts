import { PaymentAttemptStatus } from "./payment-types";
import {
  InvalidAttemptStatusTransitionError,
  PaymentDomainError,
} from "./payment-errors";

const VALID_TRANSITIONS: Record<PaymentAttemptStatus, readonly PaymentAttemptStatus[]> = {
  CREATING: ["PENDING", "APPROVED", "OUTCOME_UNKNOWN", "REJECTED", "CANCELLED"],
  PENDING: ["APPROVED", "REJECTED", "CANCELLED", "EXPIRED", "OUTCOME_UNKNOWN"],
  OUTCOME_UNKNOWN: ["APPROVED", "REJECTED", "CANCELLED", "EXPIRED"],
  APPROVED: [],
  REJECTED: [],
  CANCELLED: [],
  EXPIRED: [],
};

export interface CreatePaymentAttemptProps {
  id: string;
  intentId: string;
  idempotencyKey: string;
  requestFingerprint: string;
  externalReference: string;
  now?: Date;
}

export class PaymentAttempt {
  readonly id: string;
  readonly intentId: string;
  readonly providerPaymentId: string | null;
  readonly providerPreferenceId: string | null;
  readonly status: PaymentAttemptStatus;
  readonly idempotencyKey: string;
  readonly requestFingerprint: string;
  readonly externalReference: string;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly sanitizedErrorCode: string | null;

  constructor(props: {
    id: string;
    intentId: string;
    providerPaymentId: string | null;
    providerPreferenceId: string | null;
    status: PaymentAttemptStatus;
    idempotencyKey: string;
    requestFingerprint: string;
    externalReference: string;
    createdAt: Date;
    updatedAt: Date;
    sanitizedErrorCode: string | null;
  }) {
    if (!props.id || props.id.trim().length === 0) {
      throw new PaymentDomainError("El identificador del intento no puede estar vacío.");
    }
    if (!props.intentId || props.intentId.trim().length === 0) {
      throw new PaymentDomainError("El intento debe estar vinculado a un PaymentIntent válido.");
    }
    if (!props.idempotencyKey || props.idempotencyKey.trim().length === 0) {
      throw new PaymentDomainError("La clave de idempotencia del intento es obligatoria.");
    }
    if (!props.externalReference || props.externalReference.trim().length === 0) {
      throw new PaymentDomainError("La referencia externa es obligatoria para correlación de pago.");
    }

    this.id = props.id;
    this.intentId = props.intentId;
    this.providerPaymentId = props.providerPaymentId ?? null;
    this.providerPreferenceId = props.providerPreferenceId ?? null;
    this.status = props.status;
    this.idempotencyKey = props.idempotencyKey;
    this.requestFingerprint = props.requestFingerprint;
    this.externalReference = props.externalReference;
    this.createdAt = props.createdAt;
    this.updatedAt = props.updatedAt;
    this.sanitizedErrorCode = props.sanitizedErrorCode ?? null;
  }

  static create(props: CreatePaymentAttemptProps): PaymentAttempt {
    const now = props.now ?? new Date();
    return new PaymentAttempt({
      id: props.id,
      intentId: props.intentId,
      providerPaymentId: null,
      providerPreferenceId: null,
      status: "CREATING",
      idempotencyKey: props.idempotencyKey,
      requestFingerprint: props.requestFingerprint,
      externalReference: props.externalReference,
      createdAt: now,
      updatedAt: now,
      sanitizedErrorCode: null,
    });
  }

  private ensureValidTransition(to: PaymentAttemptStatus): void {
    const allowed = VALID_TRANSITIONS[this.status];
    if (!allowed.includes(to)) {
      throw new InvalidAttemptStatusTransitionError(this.status, to);
    }
  }

  markPreferenceCreated(preferenceId: string, now: Date = new Date()): PaymentAttempt {
    if (this.status === "PENDING") {
      if (this.providerPreferenceId === preferenceId) {
        return this; // Replay idempotente del mismo preferenceId
      }
      throw new PaymentDomainError(
        `Conflicto en intento PENDING: ya cuenta con preferenceId '${this.providerPreferenceId}', se recibió '${preferenceId}'.`,
      );
    }
    this.ensureValidTransition("PENDING");
    return new PaymentAttempt({
      ...this,
      providerPreferenceId: preferenceId,
      status: "PENDING",
      updatedAt: now,
    });
  }

  markOutcomeUnknown(errorCode?: string, now: Date = new Date()): PaymentAttempt {
    if (this.status === "OUTCOME_UNKNOWN") {
      return this; // Replay idempotente de timeout
    }
    this.ensureValidTransition("OUTCOME_UNKNOWN");
    return new PaymentAttempt({
      ...this,
      status: "OUTCOME_UNKNOWN",
      sanitizedErrorCode: errorCode ?? "TRANSPORT_TIMEOUT",
      updatedAt: now,
    });
  }

  markApproved(providerPaymentId: string, now: Date = new Date()): PaymentAttempt {
    if (!providerPaymentId || providerPaymentId.trim().length === 0) {
      throw new PaymentDomainError("El providerPaymentId es obligatorio para marcar un intento como APPROVED.");
    }
    if (this.status === "APPROVED") {
      if (this.providerPaymentId === providerPaymentId) {
        return this; // Replay idempotente del mismo webhook/aprobación
      }
      throw new PaymentDomainError(
        `Conflicto en intento APPROVED: ya aprobado con providerPaymentId '${this.providerPaymentId}', se recibió '${providerPaymentId}'.`,
      );
    }
    this.ensureValidTransition("APPROVED");
    return new PaymentAttempt({
      ...this,
      providerPaymentId,
      status: "APPROVED",
      updatedAt: now,
    });
  }

  markRejected(errorCode: string, now: Date = new Date()): PaymentAttempt {
    if (this.status === "REJECTED") {
      if (this.sanitizedErrorCode === errorCode) {
        return this; // Replay idempotente del mismo rechazo
      }
      throw new PaymentDomainError(
        `Conflicto en intento REJECTED: ya rechazado con código '${this.sanitizedErrorCode}', se recibió '${errorCode}'.`,
      );
    }
    this.ensureValidTransition("REJECTED");
    return new PaymentAttempt({
      ...this,
      status: "REJECTED",
      sanitizedErrorCode: errorCode,
      updatedAt: now,
    });
  }

  markCancelled(now: Date = new Date()): PaymentAttempt {
    if (this.status === "CANCELLED") {
      return this; // Replay idempotente de cancelación
    }
    this.ensureValidTransition("CANCELLED");
    return new PaymentAttempt({
      ...this,
      status: "CANCELLED",
      updatedAt: now,
    });
  }

  markExpired(now: Date = new Date()): PaymentAttempt {
    if (this.status === "EXPIRED") {
      return this; // Replay idempotente de expiración
    }
    this.ensureValidTransition("EXPIRED");
    return new PaymentAttempt({
      ...this,
      status: "EXPIRED",
      updatedAt: now,
    });
  }

  isTerminal(): boolean {
    return (
      this.status === "APPROVED" ||
      this.status === "REJECTED" ||
      this.status === "CANCELLED" ||
      this.status === "EXPIRED"
    );
  }
}
