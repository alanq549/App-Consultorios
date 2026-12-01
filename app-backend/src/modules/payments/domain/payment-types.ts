export type PayeeScope = "TENANT" | "PROFESSIONAL";

export type PaymentProviderType = "MERCADO_PAGO" | "STRIPE" | "PAYPAL";

export type PaymentEnvironment = "TEST" | "PRODUCTION";

export type CollectionPolicyType =
  | "TENANT_COLLECTS"
  | "PROFESSIONAL_COLLECTS"
  | "SHARED_REVENUE";

export type CollectionPolicyPrecedence =
  | "OFFERING"
  | "AFFILIATION_PROFESSIONAL"
  | "TENANT"
  | "NONE";

/** Monedas admitidas oficialmente para checkout y cobros */
export const SUPPORTED_PAYMENT_CURRENCIES = ["MXN"] as const;
export type SupportedPaymentCurrency = (typeof SUPPORTED_PAYMENT_CURRENCIES)[number];

/**
 * Snapshot estructurado de política de cobro según D-PAY-13:
 * Congela nivel de precedencia, versión de la regla, vigencia, cuenta resoluta
 * y tipo de cobro (TENANT_COLLECTS / PROFESSIONAL_COLLECTS).
 */
export interface CollectionPolicySnapshot {
  policyType: CollectionPolicyType;
  precedence: CollectionPolicyPrecedence;
  policyVersion: number;
  collectionAccountId: string;
  effectiveFrom: Date;
  effectiveTo?: Date | null;
  approvedByActorRef?: string | null;
}

/**
 * Estado de elegibilidad del intent frente a la cita o hold:
 * - OPEN: en curso; bloquea la apertura de otro checkout para evitar dobles cobros.
 * - RECONCILIATION_REQUIRED: discrepancia (ej. webhook aprobado tardío o concurrente); bloquea nuevas reservas/checkouts.
 * - RESOLVED: resuelto formalmente sin riesgo pendiente; no bloqueante.
 */
export type PaymentIntentEligibilityStatus =
  | "OPEN"
  | "RECONCILIATION_REQUIRED"
  | "RESOLVED";

/**
 * Estados del intento individual de cobro:
 * - CREATING: intento inicial antes de la respuesta del proveedor.
 * - PENDING: preferencia/checkout creada y a la espera de resolución del pagador.
 * - OUTCOME_UNKNOWN: resultado incierto por timeout/error de red en la llamada al proveedor.
 * - APPROVED: pago confirmado por el proveedor.
 * - REJECTED: pago rechazado por el proveedor.
 * - CANCELLED: intento cancelado explícitamente antes de cobro.
 * - EXPIRED: intento expirado por límite temporal del BookingHold o de la preferencia.
 */
export type PaymentAttemptStatus =
  | "CREATING"
  | "OUTCOME_UNKNOWN"
  | "PENDING"
  | "APPROVED"
  | "REJECTED"
  | "CANCELLED"
  | "EXPIRED";

export type PayeeConnectionStatus =
  | "PENDING"
  | "ACTIVE"
  | "REVOKED"
  | "ERROR";

/**
 * Estados del ciclo de vida de un BookingHold según D-PAY-2:
 * - HELD: Retención activa del slot durante el TTL inicial (10 minutos).
 * - EXPIRY_PENDING: Ventana de gracia/conciliación (+15 minutos adicionales) cuando
 *   vence el TTL y el proveedor se encuentra en resultado pendiente/incierto.
 * - EXPIRED: Hold expirado formalmente; libera el slot bajo lock una sola vez. Terminal.
 * - CONSUMED: Hold consumido con pago verificado (approvedAt <= heldExpiresAt). Terminal.
 */
export type BookingHoldStatus =
  | "HELD"
  | "EXPIRY_PENDING"
  | "EXPIRED"
  | "CONSUMED";

export interface BookingHoldSlot {
  professionalProfileId: number;
  serviceId: number;
  civilDate: string; // YYYY-MM-DD
  appointmentDate: Date; // UTC midnight
  startMin: number;
  endMin: number;
  timeZone: string;
  startsAt: Date;
  endsAt: Date;
}

export interface BookingHoldCommercialSnapshot {
  serviceName: string;
  serviceDescription: string;
  price: string; // Cadena en formato exacto Decimal(10,2)
  currency: SupportedPaymentCurrency; // 'MXN'
  durationMin: number;
  professionalName?: string | null;
  professionalLastName?: string | null;
  snapshotStatus: "VERIFIED";
}

export interface BookingHoldGuestIdentity {
  name: string;
  email?: string | null;
  phone?: string | null;
}
