"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CreateBookingHoldCheckoutUseCase = void 0;
const node_crypto_1 = require("node:crypto");
const AppError_1 = require("../../../../src/shared/errors/AppError");
const payment_attempt_1 = require("../../domain/payment-attempt");
const payment_intent_1 = require("../../domain/payment-intent");
const guest_hold_token_1 = require("../../http/guest-hold-token");
function isAllowedApplicationUrl(value) {
    let url;
    try {
        url = new URL(value);
    }
    catch {
        throw new AppError_1.AppError("La configuración de URLs de checkout no es válida.", 503, "CHECKOUT_CONFIG_INVALID");
    }
    const localHost = ["localhost", "127.0.0.1", "::1"].includes(url.hostname);
    if ((url.protocol !== "https:" && !(localHost && url.protocol === "http:")) ||
        url.username.length > 0 ||
        url.password.length > 0) {
        throw new AppError_1.AppError("Las URLs de checkout deben usar HTTPS fuera de localhost.", 503, "CHECKOUT_CONFIG_INVALID");
    }
    return url;
}
function getCheckoutConfiguration() {
    if (process.env.PAYMENTS_ENABLED !== "true") {
        throw new AppError_1.AppError("Checkout está deshabilitado.", 503, "CHECKOUT_DISABLED");
    }
    if (process.env.NODE_ENV === "production") {
        throw new AppError_1.AppError("Checkout de producción no está habilitado en esta entrega.", 503, "CHECKOUT_PRODUCTION_DISABLED");
    }
    if (process.env.PAYMENTS_ENVIRONMENT && process.env.PAYMENTS_ENVIRONMENT !== "TEST") {
        throw new AppError_1.AppError("Esta entrega solo permite el entorno TEST.", 503, "CHECKOUT_ENVIRONMENT_INVALID");
    }
    const configuredReturnBase = process.env.PAYMENTS_RETURN_BASE_URL ?? process.env.FRONTEND_URL;
    if (!configuredReturnBase) {
        throw new AppError_1.AppError("Falta configurar PAYMENTS_RETURN_BASE_URL.", 503, "CHECKOUT_CONFIG_INVALID");
    }
    const returnBase = isAllowedApplicationUrl(configuredReturnBase);
    const returnUrl = (result) => {
        const url = new URL("/payments/checkout/return", returnBase);
        url.searchParams.set("result", result);
        return url.toString();
    };
    const configuredNotificationUrl = process.env.PAYMENTS_NOTIFICATION_URL;
    if (!configuredNotificationUrl) {
        throw new AppError_1.AppError("Falta configurar PAYMENTS_NOTIFICATION_URL.", 503, "CHECKOUT_CONFIG_INVALID");
    }
    const webhookSecret = process.env.MERCADOPAGO_WEBHOOK_SECRET?.trim();
    if (!webhookSecret || webhookSecret.length < 32) {
        throw new AppError_1.AppError("Falta configurar MERCADOPAGO_WEBHOOK_SECRET.", 503, "CHECKOUT_CONFIG_INVALID");
    }
    const notificationBase = isAllowedApplicationUrl(configuredNotificationUrl);
    const notificationUrl = new URL("/api/payments/webhooks/mercado-pago", notificationBase).toString();
    return {
        environment: "TEST",
        backUrls: {
            success: returnUrl("success"),
            pending: returnUrl("pending"),
            failure: returnUrl("failure"),
        },
        notificationUrl,
        webhookSecret,
    };
}
function authorizeHold(hold, input) {
    if (hold.tenantId !== input.tenantId) {
        throw new AppError_1.AppError("BookingHold no encontrado.", 404, "BOOKING_HOLD_NOT_FOUND");
    }
    if (hold.clientUserId !== null) {
        if (input.clientUserId === undefined || input.clientUserId === null) {
            throw new AppError_1.AppError("Se requiere autenticación para pagar este hold.", 401, "CHECKOUT_AUTH_REQUIRED");
        }
        if (hold.clientUserId !== input.clientUserId) {
            throw new AppError_1.AppError("No autorizado para pagar este hold.", 403, "CHECKOUT_FORBIDDEN");
        }
        return;
    }
    if (!input.holdToken ||
        !hold.guestAccessTokenHash ||
        !(0, guest_hold_token_1.guestHoldTokenMatchesHash)(input.holdToken, hold.guestAccessTokenHash)) {
        throw new AppError_1.AppError("Se requiere X-Hold-Token válido para pagar este hold.", 401, "CHECKOUT_AUTH_REQUIRED");
    }
}
function newAttempt() {
    return {
        id: (0, node_crypto_1.randomUUID)(),
        idempotencyKey: (0, node_crypto_1.randomUUID)(),
        externalReference: (0, node_crypto_1.randomUUID)(),
    };
}
function fingerprint(input) {
    return (0, node_crypto_1.createHash)("sha256")
        .update(JSON.stringify({
        holdId: input.hold.id,
        amount: input.hold.commercialSnapshot.price,
        currency: input.hold.commercialSnapshot.currency,
        expiresAt: input.hold.heldExpiresAt.toISOString(),
        merchantConnectionRef: input.merchantConnectionRef,
        externalReference: input.attempt.externalReference,
        backUrls: input.config.backUrls,
        notificationUrl: input.config.notificationUrl ?? null,
    }))
        .digest("hex");
}
function createAttemptDomain(attempt, intentId, requestFingerprint, now) {
    return payment_attempt_1.PaymentAttempt.create({
        id: attempt.id,
        intentId,
        idempotencyKey: attempt.idempotencyKey,
        requestFingerprint,
        externalReference: attempt.externalReference,
        now,
    });
}
class CreateBookingHoldCheckoutUseCase {
    constructor(holds, slotLock, payments, payeeConfig, provider, unitOfWork, now = () => new Date()) {
        this.holds = holds;
        this.slotLock = slotLock;
        this.payments = payments;
        this.payeeConfig = payeeConfig;
        this.provider = provider;
        this.unitOfWork = unitOfWork;
        this.now = now;
    }
    async execute(input) {
        const config = getCheckoutConfiguration();
        const initialHold = await this.holds.findHoldById(input.holdId);
        if (!initialHold) {
            throw new AppError_1.AppError("BookingHold no encontrado.", 404, "BOOKING_HOLD_NOT_FOUND");
        }
        authorizeHold(initialHold, input);
        this.ensureHoldCheckoutEligible(initialHold, this.now());
        if (initialHold.tenantId === null) {
            throw new AppError_1.AppError("El hold no tiene un tenant de cobro verificable.", 409, "CHECKOUT_PAYEE_INVALID");
        }
        const expectedPolicy = initialHold.payeeScope === "TENANT" ? "TENANT_COLLECTS" : "PROFESSIONAL_COLLECTS";
        if (initialHold.collectionPolicy.policyType !== expectedPolicy) {
            throw new AppError_1.AppError("La política de cobro del hold no es compatible.", 409, "CHECKOUT_POLICY_INVALID");
        }
        if (initialHold.collectionPolicy.effectiveFrom.getTime() > this.now().getTime() ||
            (initialHold.collectionPolicy.effectiveTo &&
                initialHold.collectionPolicy.effectiveTo.getTime() < this.now().getTime())) {
            throw new AppError_1.AppError("La política de cobro del hold está fuera de vigencia.", 409, "CHECKOUT_POLICY_INVALID");
        }
        const connection = await this.payeeConfig.resolvePayeeConnection(initialHold.payeeScope, initialHold.payeeId, "MERCADO_PAGO", config.environment);
        if (!connection ||
            connection.status !== "ACTIVE" ||
            connection.environment !== config.environment ||
            connection.provider !== "MERCADO_PAGO" ||
            connection.payeeScope !== initialHold.payeeScope ||
            connection.payeeId !== initialHold.payeeId ||
            !connection.scopes.includes("checkout_pro") ||
            connection.merchantId !== initialHold.collectionPolicy.collectionAccountId) {
            throw new AppError_1.AppError("No existe una conexión de cobro activa compatible con el hold.", 409, "CHECKOUT_PAYEE_NOT_CONFIGURED");
        }
        const attemptSeed = newAttempt();
        const intentSeed = (0, node_crypto_1.randomUUID)();
        const transactionResult = await this.unitOfWork.runInTransaction(async (tx) => {
            await this.slotLock.lockSlotForHold(initialHold.slot.professionalProfileId, initialHold.slot.serviceId, tx);
            const hold = await this.holds.findHoldById(input.holdId, tx);
            if (!hold) {
                throw new AppError_1.AppError("BookingHold no encontrado.", 404, "BOOKING_HOLD_NOT_FOUND");
            }
            authorizeHold(hold, input);
            this.ensureHoldCheckoutEligible(hold, this.now());
            if (hold.tenantId !== initialHold.tenantId ||
                hold.payeeId !== initialHold.payeeId ||
                hold.collectionPolicy.collectionAccountId !== initialHold.collectionPolicy.collectionAccountId) {
                throw new AppError_1.AppError("El snapshot de cobro del hold cambió inesperadamente.", 409, "CHECKOUT_SNAPSHOT_CHANGED");
            }
            const existing = await this.payments.findLatestForBookingHold(hold.id, tx);
            if (existing) {
                if (existing.eligibilityStatus !== "OPEN") {
                    throw new AppError_1.AppError("El intento de pago requiere conciliación y no puede reabrirse.", 409, "CHECKOUT_BLOCKED");
                }
                if (existing.attemptStatus === "PENDING" && existing.checkoutUrl) {
                    return {
                        hold,
                        attemptId: existing.attemptId,
                        intentId: existing.intentId,
                        checkoutUrl: existing.checkoutUrl,
                        replayed: true,
                    };
                }
                if (existing.attemptStatus !== "REJECTED" &&
                    existing.attemptStatus !== "CANCELLED" &&
                    existing.attemptStatus !== "EXPIRED") {
                    throw new AppError_1.AppError("El resultado del checkout está pendiente de conciliación; no se creará otra preferencia.", 409, "CHECKOUT_OUTCOME_UNRESOLVED");
                }
                const requestFingerprint = fingerprint({
                    hold,
                    merchantConnectionRef: connection.id,
                    attempt: attemptSeed,
                    config,
                });
                const attempt = createAttemptDomain(attemptSeed, existing.intentId, requestFingerprint, this.now());
                await this.payments.createAttempt(attempt, tx);
                return { hold, attemptId: attempt.id, intentId: existing.intentId, replayed: false };
            }
            const intent = payment_intent_1.PaymentIntent.create({
                id: intentSeed,
                appointmentId: null,
                bookingHoldId: hold.id,
                payeeScope: hold.payeeScope,
                payeeId: hold.payeeId,
                tenantId: hold.tenantId,
                affiliationId: hold.affiliationId,
                professionalProfileId: hold.slot.professionalProfileId,
                amount: hold.commercialSnapshot.price,
                currency: hold.commercialSnapshot.currency,
                collectionPolicySnapshot: hold.collectionPolicy,
                provider: "MERCADO_PAGO",
                merchantConnectionRef: connection.id,
                expiresAt: hold.heldExpiresAt,
                now: this.now(),
            });
            const requestFingerprint = fingerprint({
                hold,
                merchantConnectionRef: connection.id,
                attempt: attemptSeed,
                config,
            });
            const attempt = createAttemptDomain(attemptSeed, intent.id, requestFingerprint, this.now());
            await this.payments.createIntentWithAttempt(intent, attempt, tx);
            return { hold, attemptId: attempt.id, intentId: intent.id, replayed: false };
        });
        if (transactionResult.checkoutUrl) {
            return {
                checkoutUrl: transactionResult.checkoutUrl,
                expiresAt: transactionResult.hold.heldExpiresAt,
                replayed: true,
            };
        }
        const providerResult = await this.provider.createCheckout({
            intentId: transactionResult.intentId,
            attemptId: transactionResult.attemptId,
            amount: transactionResult.hold.commercialSnapshot.price,
            currency: transactionResult.hold.commercialSnapshot.currency,
            description: transactionResult.hold.commercialSnapshot.serviceName,
            merchantConnectionRef: connection.id,
            externalReference: attemptSeed.externalReference,
            expiresAt: transactionResult.hold.heldExpiresAt,
            backUrls: this.backUrlsForHold(config.backUrls, transactionResult.hold.id),
            notificationUrl: this.notificationUrlForConnection(config.notificationUrl, connection.id, config.webhookSecret),
        }, attemptSeed.idempotencyKey, {
            payeeScope: transactionResult.hold.payeeScope,
            payeeId: transactionResult.hold.payeeId,
            environment: config.environment,
        });
        if (providerResult.status === "REJECTED") {
            await this.payments.markRejected(transactionResult.attemptId, this.sanitizeProviderCode(providerResult.errorCode));
            throw new AppError_1.AppError("Mercado Pago rechazó la creación del checkout.", 502, "CHECKOUT_REJECTED");
        }
        if (providerResult.status === "OUTCOME_UNKNOWN") {
            await this.payments.markOutcomeUnknown(transactionResult.attemptId, "PROVIDER_OUTCOME_UNKNOWN");
            throw new AppError_1.AppError("No se pudo confirmar la creación del checkout. El intento quedó bloqueado para conciliación.", 503, "CHECKOUT_OUTCOME_UNKNOWN");
        }
        const session = providerResult.session;
        if (session.provider !== "MERCADO_PAGO" ||
            session.externalReference !== attemptSeed.externalReference ||
            session.expiresAt.getTime() !== transactionResult.hold.heldExpiresAt.getTime()) {
            await this.payments.markOutcomeUnknown(transactionResult.attemptId, "PROVIDER_RESPONSE_MISMATCH", session.preferenceId);
            throw new AppError_1.AppError("La respuesta del proveedor no coincide con el intento; quedó bloqueado para conciliación.", 503, "CHECKOUT_OUTCOME_UNKNOWN");
        }
        const stillEligible = await this.unitOfWork.runInTransaction(async (tx) => {
            await this.slotLock.lockSlotForHold(transactionResult.hold.slot.professionalProfileId, transactionResult.hold.slot.serviceId, tx);
            const hold = await this.holds.findHoldById(input.holdId, tx);
            if (!hold ||
                hold.status !== "HELD" ||
                hold.heldExpiresAt.getTime() <= this.now().getTime()) {
                await this.payments.markOutcomeUnknown(transactionResult.attemptId, "HOLD_EXPIRED_DURING_CHECKOUT", session.preferenceId, tx);
                return false;
            }
            await this.payments.markPreferenceCreated(transactionResult.attemptId, session.preferenceId, session.initPointUrl, tx);
            return true;
        });
        if (!stillEligible) {
            const cancellation = await this.provider.cancelCheckout(session.preferenceId, connection.id, {
                payeeScope: transactionResult.hold.payeeScope,
                payeeId: transactionResult.hold.payeeId,
                environment: config.environment,
            });
            if (cancellation.status === "CANCELLED") {
                await this.payments.markCancelled(transactionResult.attemptId);
            }
            throw new AppError_1.AppError("El hold venció durante la creación del checkout; no se entregó la URL.", 409, "CHECKOUT_HOLD_EXPIRED");
        }
        return {
            checkoutUrl: session.initPointUrl,
            expiresAt: session.expiresAt,
            replayed: false,
        };
    }
    ensureHoldCheckoutEligible(hold, now) {
        if (hold.commercialSnapshot.snapshotStatus !== "VERIFIED") {
            throw new AppError_1.AppError("El snapshot comercial del hold no está verificado.", 409, "CHECKOUT_SNAPSHOT_INVALID");
        }
        if (hold.status !== "HELD" || hold.heldExpiresAt.getTime() <= now.getTime()) {
            throw new AppError_1.AppError("El hold expiró o ya no admite un checkout nuevo.", 409, "CHECKOUT_HOLD_EXPIRED");
        }
    }
    backUrlsForHold(backUrls, holdId) {
        return Object.fromEntries(Object.entries(backUrls).map(([result, value]) => {
            const url = new URL(value);
            url.searchParams.set("hold_id", holdId);
            return [result, url.toString()];
        }));
    }
    notificationUrlForConnection(baseUrl, connectionId, secret) {
        const url = new URL(baseUrl);
        const signature = (0, node_crypto_1.createHmac)("sha256", secret).update(`connection_id:${connectionId};`).digest("hex");
        url.pathname = `${url.pathname.replace(/\/$/, "")}/${encodeURIComponent(connectionId)}/${signature}`;
        return url.toString();
    }
    sanitizeProviderCode(errorCode) {
        return /^[A-Z0-9_]{1,60}$/.test(errorCode) ? errorCode : "PROVIDER_REJECTED";
    }
}
exports.CreateBookingHoldCheckoutUseCase = CreateBookingHoldCheckoutUseCase;
