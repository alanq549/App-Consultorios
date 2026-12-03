"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.InvalidBookingHoldCommercialSnapshotError = exports.BookingHoldSlotOccupiedError = exports.BookingHoldNotEligibleForConsumptionError = exports.BookingHoldAlreadyConsumedError = exports.BookingHoldExpiredError = exports.InvalidBookingHoldStatusTransitionError = exports.InvalidAttemptStatusTransitionError = exports.PayeeNotConfiguredError = exports.PaymentIntentReconciliationBlockedError = exports.PaymentIntentAlreadyActiveError = exports.InvalidPayeeScopeError = exports.UnsupportedPaymentCurrencyError = exports.InvalidPaymentAmountError = exports.PaymentDomainError = void 0;
class PaymentDomainError extends Error {
    constructor(message) {
        super(message);
        this.name = "PaymentDomainError";
    }
}
exports.PaymentDomainError = PaymentDomainError;
class InvalidPaymentAmountError extends PaymentDomainError {
    constructor(amount) {
        super(`El monto debe ser una cadena decimal en formato exacto Decimal(10,2) mayor a cero y hasta 8 dígitos enteros (ej. '150.00'). Valor recibido: '${amount}'`);
        this.name = "InvalidPaymentAmountError";
    }
}
exports.InvalidPaymentAmountError = InvalidPaymentAmountError;
class UnsupportedPaymentCurrencyError extends PaymentDomainError {
    constructor(currency, supported) {
        super(`Moneda no soportada: '${currency}'. Monedas permitidas en este lanzamiento: ${supported.join(", ")}.`);
        this.name = "UnsupportedPaymentCurrencyError";
    }
}
exports.UnsupportedPaymentCurrencyError = UnsupportedPaymentCurrencyError;
class InvalidPayeeScopeError extends PaymentDomainError {
    constructor(message) {
        super(message);
        this.name = "InvalidPayeeScopeError";
    }
}
exports.InvalidPayeeScopeError = InvalidPayeeScopeError;
class PaymentIntentAlreadyActiveError extends PaymentDomainError {
    constructor(targetId) {
        super(`Ya existe un intento de pago activo o en conciliación para el objetivo ${targetId}.`);
        this.name = "PaymentIntentAlreadyActiveError";
    }
}
exports.PaymentIntentAlreadyActiveError = PaymentIntentAlreadyActiveError;
class PaymentIntentReconciliationBlockedError extends PaymentDomainError {
    constructor(intentId) {
        super(`El intento de pago ${intentId} se encuentra en RECONCILIATION_REQUIRED. No puede resolverse directamente sin una acción de conciliación auditada.`);
        this.name = "PaymentIntentReconciliationBlockedError";
    }
}
exports.PaymentIntentReconciliationBlockedError = PaymentIntentReconciliationBlockedError;
class PayeeNotConfiguredError extends PaymentDomainError {
    constructor(scope, id, provider) {
        super(`El payee ${scope}:${id} no cuenta con una conexión activa verificada para el proveedor ${provider}.`);
        this.name = "PayeeNotConfiguredError";
    }
}
exports.PayeeNotConfiguredError = PayeeNotConfiguredError;
class InvalidAttemptStatusTransitionError extends PaymentDomainError {
    constructor(from, to) {
        super(`Transición de estado de intento inválida: de '${from}' hacia '${to}'.`);
        this.name = "InvalidAttemptStatusTransitionError";
    }
}
exports.InvalidAttemptStatusTransitionError = InvalidAttemptStatusTransitionError;
class InvalidBookingHoldStatusTransitionError extends PaymentDomainError {
    constructor(from, to) {
        super(`Transición de estado de BookingHold inválida: de '${from}' hacia '${to}'.`);
        this.name = "InvalidBookingHoldStatusTransitionError";
    }
}
exports.InvalidBookingHoldStatusTransitionError = InvalidBookingHoldStatusTransitionError;
class BookingHoldExpiredError extends PaymentDomainError {
    constructor(holdId) {
        super(`El BookingHold ${holdId} ya ha expirado y no puede ser modificado ni consumido.`);
        this.name = "BookingHoldExpiredError";
    }
}
exports.BookingHoldExpiredError = BookingHoldExpiredError;
class BookingHoldAlreadyConsumedError extends PaymentDomainError {
    constructor(holdId) {
        super(`El BookingHold ${holdId} ya ha sido consumido.`);
        this.name = "BookingHoldAlreadyConsumedError";
    }
}
exports.BookingHoldAlreadyConsumedError = BookingHoldAlreadyConsumedError;
class BookingHoldNotEligibleForConsumptionError extends PaymentDomainError {
    constructor(reason) {
        super(`El BookingHold no es elegible para consumo: ${reason}`);
        this.name = "BookingHoldNotEligibleForConsumptionError";
    }
}
exports.BookingHoldNotEligibleForConsumptionError = BookingHoldNotEligibleForConsumptionError;
class BookingHoldSlotOccupiedError extends PaymentDomainError {
    constructor(message = "El horario solicitado ya se encuentra reservado por otra cita o hold activo.") {
        super(message);
        this.name = "BookingHoldSlotOccupiedError";
    }
}
exports.BookingHoldSlotOccupiedError = BookingHoldSlotOccupiedError;
class InvalidBookingHoldCommercialSnapshotError extends PaymentDomainError {
    constructor(message) {
        super(`Snapshot comercial de BookingHold inválido: ${message}`);
        this.name = "InvalidBookingHoldCommercialSnapshotError";
    }
}
exports.InvalidBookingHoldCommercialSnapshotError = InvalidBookingHoldCommercialSnapshotError;
