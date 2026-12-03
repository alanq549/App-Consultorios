"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PayeePaymentConnection = void 0;
const payment_errors_1 = require("./payment-errors");
class PayeePaymentConnection {
    constructor(props) {
        if (!props.id || props.id.trim().length === 0) {
            throw new payment_errors_1.PaymentDomainError("El identificador de la conexión no puede estar vacío.");
        }
        if (!props.merchantId || props.merchantId.trim().length === 0) {
            throw new payment_errors_1.PaymentDomainError("El merchantId de la cuenta conectada es obligatorio.");
        }
        if (!props.secretVaultRef || props.secretVaultRef.trim().length === 0) {
            throw new payment_errors_1.PaymentDomainError("La referencia al secreto en vault es obligatoria.");
        }
        this.id = props.id;
        this.payeeScope = props.payeeScope;
        this.payeeId = props.payeeId;
        this.tenantId = props.tenantId ?? null;
        this.provider = props.provider;
        this.merchantId = props.merchantId;
        this.secretVaultRef = props.secretVaultRef;
        this.status = props.status;
        this.scopes = Object.freeze([...props.scopes]);
        this.environment = props.environment;
        this.createdAt = props.createdAt;
        this.updatedAt = props.updatedAt;
    }
    static create(props) {
        const now = props.now ?? new Date();
        return new PayeePaymentConnection({
            id: props.id,
            payeeScope: props.payeeScope,
            payeeId: props.payeeId,
            tenantId: props.tenantId ?? null,
            provider: props.provider,
            merchantId: props.merchantId,
            secretVaultRef: props.secretVaultRef,
            status: "ACTIVE",
            scopes: props.scopes ?? [],
            environment: props.environment,
            createdAt: now,
            updatedAt: now,
        });
    }
    isActive() {
        return this.status === "ACTIVE";
    }
    canExecuteCheckout() {
        return this.isActive();
    }
}
exports.PayeePaymentConnection = PayeePaymentConnection;
