export class PaymentDomainError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PaymentDomainError";
  }
}

export class InvalidPaymentAmountError extends PaymentDomainError {
  constructor(amount: string) {
    super(
      `El monto debe ser una cadena decimal en formato exacto Decimal(10,2) mayor a cero y hasta 8 dígitos enteros (ej. '150.00'). Valor recibido: '${amount}'`,
    );
    this.name = "InvalidPaymentAmountError";
  }
}

export class UnsupportedPaymentCurrencyError extends PaymentDomainError {
  constructor(currency: string, supported: readonly string[]) {
    super(
      `Moneda no soportada: '${currency}'. Monedas permitidas en este lanzamiento: ${supported.join(", ")}.`,
    );
    this.name = "UnsupportedPaymentCurrencyError";
  }
}

export class InvalidPayeeScopeError extends PaymentDomainError {
  constructor(message: string) {
    super(message);
    this.name = "InvalidPayeeScopeError";
  }
}

export class PaymentIntentAlreadyActiveError extends PaymentDomainError {
  constructor(targetId: string | number) {
    super(`Ya existe un intento de pago activo o en conciliación para el objetivo ${targetId}.`);
    this.name = "PaymentIntentAlreadyActiveError";
  }
}

export class PaymentIntentReconciliationBlockedError extends PaymentDomainError {
  constructor(intentId: string) {
    super(
      `El intento de pago ${intentId} se encuentra en RECONCILIATION_REQUIRED. No puede resolverse directamente sin una acción de conciliación auditada.`,
    );
    this.name = "PaymentIntentReconciliationBlockedError";
  }
}

export class PayeeNotConfiguredError extends PaymentDomainError {
  constructor(scope: string, id: number, provider: string) {
    super(`El payee ${scope}:${id} no cuenta con una conexión activa verificada para el proveedor ${provider}.`);
    this.name = "PayeeNotConfiguredError";
  }
}

export class InvalidAttemptStatusTransitionError extends PaymentDomainError {
  constructor(from: string, to: string) {
    super(`Transición de estado de intento inválida: de '${from}' hacia '${to}'.`);
    this.name = "InvalidAttemptStatusTransitionError";
  }
}

export class InvalidBookingHoldStatusTransitionError extends PaymentDomainError {
  constructor(from: string, to: string) {
    super(`Transición de estado de BookingHold inválida: de '${from}' hacia '${to}'.`);
    this.name = "InvalidBookingHoldStatusTransitionError";
  }
}

export class BookingHoldExpiredError extends PaymentDomainError {
  constructor(holdId: string) {
    super(`El BookingHold ${holdId} ya ha expirado y no puede ser modificado ni consumido.`);
    this.name = "BookingHoldExpiredError";
  }
}

export class BookingHoldAlreadyConsumedError extends PaymentDomainError {
  constructor(holdId: string) {
    super(`El BookingHold ${holdId} ya ha sido consumido.`);
    this.name = "BookingHoldAlreadyConsumedError";
  }
}

export class BookingHoldNotEligibleForConsumptionError extends PaymentDomainError {
  constructor(reason: string) {
    super(`El BookingHold no es elegible para consumo: ${reason}`);
    this.name = "BookingHoldNotEligibleForConsumptionError";
  }
}

export class BookingHoldSlotOccupiedError extends PaymentDomainError {
  constructor(message = "El horario solicitado ya se encuentra reservado por otra cita o hold activo.") {
    super(message);
    this.name = "BookingHoldSlotOccupiedError";
  }
}

export class InvalidBookingHoldCommercialSnapshotError extends PaymentDomainError {
  constructor(message: string) {
    super(`Snapshot comercial de BookingHold inválido: ${message}`);
    this.name = "InvalidBookingHoldCommercialSnapshotError";
  }
}
