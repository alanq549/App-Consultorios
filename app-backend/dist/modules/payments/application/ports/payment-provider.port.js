"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.validateCheckoutAmount = validateCheckoutAmount;
const payment_intent_1 = require("../../domain/payment-intent");
const payment_errors_1 = require("../../domain/payment-errors");
function validateCheckoutAmount(amount) {
    if (!(0, payment_intent_1.isValidDecimal10_2)(amount)) {
        throw new payment_errors_1.InvalidPaymentAmountError(amount);
    }
}
