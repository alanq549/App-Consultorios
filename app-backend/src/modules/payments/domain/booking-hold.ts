import {
  BookingHoldCommercialSnapshot,
  BookingHoldGuestIdentity,
  BookingHoldSlot,
  BookingHoldStatus,
  CollectionPolicySnapshot,
  PayeeScope,
  SUPPORTED_PAYMENT_CURRENCIES,
} from "./payment-types";
import {
  BookingHoldAlreadyConsumedError,
  BookingHoldExpiredError,
  BookingHoldNotEligibleForConsumptionError,
  InvalidBookingHoldCommercialSnapshotError,
  InvalidBookingHoldStatusTransitionError,
  PaymentDomainError,
} from "./payment-errors";
import { isValidDecimal10_2 } from "./payment-intent";

/** Duración aprobada del hold: 10 minutos (D-PAY-2) */
export const BOOKING_HOLD_DURATION_MS = 10 * 60 * 1000;

/** Ventana adicional de conciliación: 15 minutos (D-PAY-2) */
export const BOOKING_HOLD_CONCILIATION_WINDOW_MS = 15 * 60 * 1000;

/** Motivos de fallo terminal que permiten expiración y liberación anticipada del slot */
export const BOOKING_HOLD_DEFINITIVE_FAILURE_REASONS = [
  "PAYMENT_REJECTED",
  "PAYMENT_CANCELLED",
  "CUSTOMER_ABANDONED",
] as const;

export type BookingHoldDefinitiveFailureReason =
  (typeof BOOKING_HOLD_DEFINITIVE_FAILURE_REASONS)[number];

export interface BookingHoldProps {
  id: string;
  slot: BookingHoldSlot;
  commercialSnapshot: BookingHoldCommercialSnapshot;
  payeeScope: PayeeScope;
  payeeId: number;
  tenantId?: number | null;
  affiliationId?: number | null;
  collectionPolicy: CollectionPolicySnapshot;
  clientUserId?: number | null;
  guestIdentity?: BookingHoldGuestIdentity | null;
  guestAccessTokenHash?: string | null;
  idempotencyKey?: string;
  status?: BookingHoldStatus;
  heldExpiresAt?: Date;
  expiryPendingUntil?: Date;
  consumedAt?: Date | null;
  releasedAt?: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
  version?: number;
}

export class BookingHold {
  readonly id: string;
  readonly slot: Readonly<BookingHoldSlot>;
  readonly commercialSnapshot: Readonly<BookingHoldCommercialSnapshot>;
  readonly payeeScope: PayeeScope;
  readonly payeeId: number;
  readonly tenantId: number | null;
  readonly affiliationId: number | null;
  readonly collectionPolicy: Readonly<CollectionPolicySnapshot>;
  readonly clientUserId: number | null;
  readonly guestIdentity: Readonly<BookingHoldGuestIdentity> | null;
  readonly guestAccessTokenHash: string | null;
  readonly idempotencyKey: string | null;

  private _status: BookingHoldStatus;
  readonly heldExpiresAt: Date;
  readonly expiryPendingUntil: Date;
  private _consumedAt: Date | null;
  private _releasedAt: Date | null;
  readonly createdAt: Date;
  private _updatedAt: Date;
  private _version: number;

  private constructor(props: BookingHoldProps) {
    this.id = props.id;
    this.payeeScope = props.payeeScope;
    this.payeeId = props.payeeId;
    this.tenantId = props.tenantId ?? null;
    this.affiliationId = props.affiliationId ?? null;
    this.clientUserId = props.clientUserId ?? null;
    this.guestIdentity = props.guestIdentity ? Object.freeze({ ...props.guestIdentity }) : null;
    this.guestAccessTokenHash = props.guestAccessTokenHash ?? null;
    this.idempotencyKey = props.idempotencyKey ?? null;

    this._status = props.status ?? "HELD";
    this.createdAt = props.createdAt ?? new Date();
    this._updatedAt = props.updatedAt ?? this.createdAt;
    this._version = props.version ?? 1;
    this._consumedAt = props.consumedAt ?? null;
    this._releasedAt = props.releasedAt ?? null;

    this.heldExpiresAt =
      props.heldExpiresAt ??
      new Date(this.createdAt.getTime() + BOOKING_HOLD_DURATION_MS);
    this.expiryPendingUntil =
      props.expiryPendingUntil ??
      new Date(this.heldExpiresAt.getTime() + BOOKING_HOLD_CONCILIATION_WINDOW_MS);

    this.slot = Object.freeze({ ...props.slot });
    this.commercialSnapshot = Object.freeze({ ...props.commercialSnapshot });
    this.collectionPolicy = Object.freeze({ ...props.collectionPolicy });
  }

  static create(params: {
    id: string;
    slot: BookingHoldSlot;
    commercialSnapshot: BookingHoldCommercialSnapshot;
    payeeScope: PayeeScope;
    payeeId: number;
    tenantId?: number | null;
    affiliationId?: number | null;
    collectionPolicy: CollectionPolicySnapshot;
    clientUserId?: number | null;
    guestIdentity?: BookingHoldGuestIdentity | null;
    guestAccessTokenHash?: string | null;
    idempotencyKey?: string;
    now?: Date;
  }): BookingHold {
    BookingHold.validateSlot(params.slot);
    BookingHold.validateCommercialSnapshot(params.commercialSnapshot);
    BookingHold.validatePolicy(params.collectionPolicy, params.payeeScope, params.payeeId);

    const now = params.now ?? new Date();
    const heldExpiresAt = new Date(now.getTime() + BOOKING_HOLD_DURATION_MS);
    const expiryPendingUntil = new Date(
      heldExpiresAt.getTime() + BOOKING_HOLD_CONCILIATION_WINDOW_MS,
    );

    return new BookingHold({
      id: params.id,
      slot: params.slot,
      commercialSnapshot: params.commercialSnapshot,
      payeeScope: params.payeeScope,
      payeeId: params.payeeId,
      tenantId: params.tenantId,
      affiliationId: params.affiliationId,
      collectionPolicy: params.collectionPolicy,
      clientUserId: params.clientUserId,
      guestIdentity: params.guestIdentity,
      guestAccessTokenHash: params.guestAccessTokenHash,
      idempotencyKey: params.idempotencyKey,
      status: "HELD",
      heldExpiresAt,
      expiryPendingUntil,
      createdAt: now,
      updatedAt: now,
      version: 1,
    });
  }

  static rehydrate(props: BookingHoldProps): BookingHold {
    return new BookingHold(props);
  }

  get status(): BookingHoldStatus {
    return this._status;
  }

  get consumedAt(): Date | null {
    return this._consumedAt;
  }

  get releasedAt(): Date | null {
    return this._releasedAt;
  }

  get updatedAt(): Date {
    return this._updatedAt;
  }

  get version(): number {
    return this._version;
  }

  /**
   * Determina si el hold es elegible para ser consumido según D-PAY-2:
   * 1. El hold se encuentra en HELD o EXPIRY_PENDING (no terminal).
   * 2. El pago no es futuro con respecto a la fecha actual de evaluación (approvedAt <= now).
   * 3. El pago fue aprobado por el PSP antes o en el vencimiento del hold (approvedAt <= heldExpiresAt).
   * 4. El momento actual no excede la ventana total de conciliación (now <= expiryPendingUntil).
   */
  canBeConsumed(now: Date, approvedAt: Date): boolean {
    if (this._status !== "HELD" && this._status !== "EXPIRY_PENDING") {
      return false;
    }
    if (approvedAt.getTime() > now.getTime()) {
      return false; // approvedAt no puede ser futuro
    }
    if (approvedAt.getTime() > this.heldExpiresAt.getTime()) {
      return false;
    }
    if (now.getTime() > this.expiryPendingUntil.getTime()) {
      return false;
    }
    return true;
  }

  /**
   * Marca el hold como consumido de forma autoritativa.
   * Lanza error si las reglas temporales de D-PAY-2 no se satisfacen.
   */
  markConsumed(now: Date, approvedAt: Date): BookingHold {
    if (this._status === "CONSUMED") {
      return this; // Idempotente si ya fue consumido
    }
    if (this._status === "EXPIRED") {
      throw new BookingHoldExpiredError(this.id);
    }
    if (approvedAt.getTime() > now.getTime()) {
      throw new BookingHoldNotEligibleForConsumptionError(
        `La fecha de aprobación no puede ser futura respecto al momento de consumo (approvedAt: ${approvedAt.toISOString()} > now: ${now.toISOString()})`,
      );
    }
    if (approvedAt.getTime() > this.heldExpiresAt.getTime()) {
      throw new BookingHoldNotEligibleForConsumptionError(
        `El pago fue aprobado fuera del tiempo de retención del hold (approvedAt: ${approvedAt.toISOString()} > heldExpiresAt: ${this.heldExpiresAt.toISOString()})`,
      );
    }
    if (now.getTime() > this.expiryPendingUntil.getTime()) {
      throw new BookingHoldNotEligibleForConsumptionError(
        `La ventana de conciliación del hold ha vencido (now: ${now.toISOString()} > expiryPendingUntil: ${this.expiryPendingUntil.toISOString()})`,
      );
    }
    if (this._status !== "HELD" && this._status !== "EXPIRY_PENDING") {
      throw new InvalidBookingHoldStatusTransitionError(this._status, "CONSUMED");
    }

    this._status = "CONSUMED";
    this._consumedAt = now;
    this._updatedAt = now;
    this._version += 1;
    return this;
  }

  /**
   * Transiciona el hold a EXPIRY_PENDING cuando el TTL de 10 minutos se cumplió
   * y el intento de pago está pendiente o en resultado incierto en el proveedor.
   */
  markExpiryPending(now: Date): BookingHold {
    if (this._status === "EXPIRY_PENDING") {
      return this; // Idempotente
    }
    if (this._status === "EXPIRED") {
      throw new BookingHoldExpiredError(this.id);
    }
    if (this._status === "CONSUMED") {
      throw new BookingHoldAlreadyConsumedError(this.id);
    }
    if (this._status !== "HELD") {
      throw new InvalidBookingHoldStatusTransitionError(this._status, "EXPIRY_PENDING");
    }
    if (now.getTime() < this.heldExpiresAt.getTime()) {
      throw new PaymentDomainError(
        "No se puede pasar a EXPIRY_PENDING antes de que venza el TTL de 10 minutos del hold.",
      );
    }
    if (now.getTime() > this.expiryPendingUntil.getTime()) {
      throw new PaymentDomainError(
        "La ventana de gracia de 15 minutos ya ha vencido; debe expirar directamente a EXPIRED.",
      );
    }

    this._status = "EXPIRY_PENDING";
    this._updatedAt = now;
    this._version += 1;
    return this;
  }

  /**
   * Expira el hold definitivamente, liberando el slot para nuevas reservas una sola vez.
   * Exige el momento temporal correspondiente:
   * - Desde HELD, requiere que now > expiryPendingUntil, salvo que se proporcione un motivo
   *   de fallo terminal definitivo (rechazo o cancelación explícita).
   * - Desde EXPIRY_PENDING, requiere que now > expiryPendingUntil, salvo rechazo o cancelación explícita.
   */
  markExpired(now: Date, reason?: string): BookingHold {
    if (this._status === "EXPIRED") {
      return this; // Idempotente
    }
    if (this._status === "CONSUMED") {
      throw new BookingHoldAlreadyConsumedError(this.id);
    }
    if (this._status !== "HELD" && this._status !== "EXPIRY_PENDING") {
      throw new InvalidBookingHoldStatusTransitionError(this._status, "EXPIRED");
    }

    const isDefinitiveFailure =
      !!reason &&
      BOOKING_HOLD_DEFINITIVE_FAILURE_REASONS.includes(
        reason as BookingHoldDefinitiveFailureReason,
      );

    if (this._status === "HELD") {
      if (!isDefinitiveFailure) {
        if (now.getTime() <= this.heldExpiresAt.getTime()) {
          throw new PaymentDomainError(
            "No se puede expirar el hold prematuramente durante su periodo de retención de 10 minutos sin un motivo de rechazo o cancelación definitivo.",
          );
        }
        if (now.getTime() <= this.expiryPendingUntil.getTime()) {
          throw new PaymentDomainError(
            "El hold no puede expirar directamente a EXPIRED durante la ventana de conciliación de 15 minutos; debe transicionar a EXPIRY_PENDING salvo rechazo o cancelación explícita.",
          );
        }
      }
    } else if (this._status === "EXPIRY_PENDING") {
      if (!isDefinitiveFailure && now.getTime() <= this.expiryPendingUntil.getTime()) {
        throw new PaymentDomainError(
          "No se puede expirar el hold desde EXPIRY_PENDING antes de que venza la ventana adicional (expiryPendingUntil) sin un motivo de rechazo o cancelación definitivo.",
        );
      }
    }

    this._status = "EXPIRED";
    this._releasedAt = now;
    this._updatedAt = now;
    this._version += 1;
    return this;
  }

  private static validateSlot(slot: BookingHoldSlot): void {
    if (!slot.professionalProfileId || slot.professionalProfileId <= 0) {
      throw new PaymentDomainError("El profesional asociado al slot es inválido.");
    }
    if (!slot.serviceId || slot.serviceId <= 0) {
      throw new PaymentDomainError("El servicio asociado al slot es inválido.");
    }
    if (slot.startsAt.getTime() >= slot.endsAt.getTime()) {
      throw new PaymentDomainError("El inicio del slot debe ser anterior a su fin.");
    }
    if (slot.startMin >= slot.endMin) {
      throw new PaymentDomainError("startMin debe ser menor que endMin en el slot.");
    }
  }

  private static validateCommercialSnapshot(snapshot: BookingHoldCommercialSnapshot): void {
    if (snapshot.snapshotStatus !== "VERIFIED") {
      throw new InvalidBookingHoldCommercialSnapshotError(
        "El snapshot comercial debe estar en estado 'VERIFIED'.",
      );
    }
    if (!snapshot.serviceName || snapshot.serviceName.trim().length === 0) {
      throw new InvalidBookingHoldCommercialSnapshotError(
        "El nombre del servicio en el snapshot comercial es obligatorio.",
      );
    }
    if (!isValidDecimal10_2(snapshot.price)) {
      throw new InvalidBookingHoldCommercialSnapshotError(
        `El precio del snapshot comercial debe ser un Decimal(10,2) válido mayor a cero. Valor: '${snapshot.price}'`,
      );
    }
    if (
      !snapshot.currency ||
      !SUPPORTED_PAYMENT_CURRENCIES.includes(
        snapshot.currency as (typeof SUPPORTED_PAYMENT_CURRENCIES)[number],
      )
    ) {
      throw new InvalidBookingHoldCommercialSnapshotError(
        `La moneda '${snapshot.currency}' no está soportada.`,
      );
    }
    if (!snapshot.durationMin || snapshot.durationMin <= 0) {
      throw new InvalidBookingHoldCommercialSnapshotError(
        "La duración del servicio debe ser mayor a cero minutos.",
      );
    }
  }

  private static validatePolicy(
    policy: CollectionPolicySnapshot,
    payeeScope: PayeeScope,
    payeeId: number,
  ): void {
    if (!policy.collectionAccountId || policy.collectionAccountId.trim().length === 0) {
      throw new PaymentDomainError(
        "La política de cobro debe tener una collectionAccountId válida.",
      );
    }
    if (payeeScope === "TENANT" && policy.policyType !== "TENANT_COLLECTS") {
      throw new PaymentDomainError(
        `Inconsistencia: payeeScope es TENANT pero policyType es '${policy.policyType}'.`,
      );
    }
    if (payeeScope === "PROFESSIONAL" && policy.policyType !== "PROFESSIONAL_COLLECTS") {
      throw new PaymentDomainError(
        `Inconsistencia: payeeScope es PROFESSIONAL pero policyType es '${policy.policyType}'.`,
      );
    }
    if (!payeeId || payeeId <= 0) {
      throw new PaymentDomainError("payeeId debe ser un identificador positivo.");
    }
  }
}
