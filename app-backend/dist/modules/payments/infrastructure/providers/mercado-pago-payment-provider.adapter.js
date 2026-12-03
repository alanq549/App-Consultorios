"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.MercadoPagoPaymentProviderAdapter = exports.EnvVaultPayeeSecretResolver = void 0;
const node_crypto_1 = require("node:crypto");
const prisma_1 = __importDefault(require("../../../../src/shared/database/prisma"));
/**
 * Resuelve secretos por referencia de vault usando variables de entorno específicas
 * de la referencia (ej. `PAYEE_SECRET_<REF_NORMALIZADA>`), sin recurrir jamás a un
 * token global compartido entre payees (D-PAY-8).
 */
class EnvVaultPayeeSecretResolver {
    constructor(env = process.env) {
        this.env = env;
    }
    async resolveSecret(secretVaultRef) {
        if (!secretVaultRef || secretVaultRef.trim().length === 0) {
            return null;
        }
        const normalized = secretVaultRef
            .trim()
            .toUpperCase()
            .replace(/[^A-Z0-9]+/g, "_");
        const token = this.env[`PAYEE_SECRET_${normalized}`];
        return token && token.trim().length > 0 ? token.trim() : null;
    }
}
exports.EnvVaultPayeeSecretResolver = EnvVaultPayeeSecretResolver;
/**
 * Adaptador server-to-server para Mercado Pago (D-PAY-8).
 * Resuelve credenciales exclusivamente por conexión/payee verificando
 * `environment`, `payeeScope` y `payeeId` (fail-closed ante ambigüedad o ausencia).
 */
class MercadoPagoPaymentProviderAdapter {
    constructor(db = prisma_1.default, secretResolver = new EnvVaultPayeeSecretResolver(), baseUrl = "https://api.mercadopago.com", defaultEnvironment = process.env.NODE_ENV === "production" ? "PRODUCTION" : "TEST") {
        this.db = db;
        this.secretResolver = secretResolver;
        this.baseUrl = baseUrl;
        this.defaultEnvironment = defaultEnvironment;
    }
    async resolveAccessTokenForMerchant(merchantConnectionRef, context) {
        if (!merchantConnectionRef || merchantConnectionRef.trim().length === 0) {
            throw new Error("merchantConnectionRef es obligatorio para resolver credenciales del payee.");
        }
        const environment = context?.environment ?? this.defaultEnvironment;
        const connections = await this.db.payeeConnection.findMany({
            where: {
                OR: [{ id: merchantConnectionRef }, { merchantId: merchantConnectionRef }],
                provider: "MERCADO_PAGO",
                environment,
                status: "ACTIVE",
                ...(context?.payeeScope !== undefined ? { payeeScope: context.payeeScope } : {}),
                ...(context?.payeeId !== undefined ? { payeeId: context.payeeId } : {}),
            },
            take: 2,
            select: {
                id: true,
                secretVaultRef: true,
                payeeScope: true,
                payeeId: true,
                environment: true,
            },
        });
        if (connections.length === 0) {
            throw new Error(`No existe PayeeConnection ACTIVE para '${merchantConnectionRef}' en MERCADO_PAGO (${environment}).`);
        }
        if (connections.length > 1) {
            throw new Error(`Ambigüedad: múltiples PayeeConnection ACTIVE coinciden con '${merchantConnectionRef}' en ${environment}.`);
        }
        const connection = connections[0];
        const token = await this.secretResolver.resolveSecret(connection.secretVaultRef);
        if (!token) {
            throw new Error(`No se pudo resolver la credencial aislada (secretVaultRef='${connection.secretVaultRef}') para la conexión ${connection.id}.`);
        }
        return token;
    }
    async createCheckout(input, idempotencyKey, context) {
        let accessToken;
        try {
            accessToken = await this.resolveAccessTokenForMerchant(input.merchantConnectionRef, context);
        }
        catch (err) {
            return {
                status: "REJECTED",
                errorCode: "PAYEE_CREDENTIALS_UNAVAILABLE",
                message: "No fue posible resolver la credencial de la conexión de cobro.",
            };
        }
        let useAutoReturn = false;
        if (input.backUrls?.success) {
            try {
                useAutoReturn = new URL(input.backUrls.success).protocol === "https:";
            }
            catch {
                useAutoReturn = false;
            }
        }
        try {
            const response = await fetch(`${this.baseUrl}/checkout/preferences`, {
                method: "POST",
                signal: AbortSignal.timeout(15000),
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${accessToken}`,
                    "X-Idempotency-Key": idempotencyKey,
                },
                body: JSON.stringify({
                    items: [
                        {
                            title: input.description,
                            quantity: 1,
                            unit_price: Number(input.amount),
                            currency_id: input.currency,
                        },
                    ],
                    external_reference: input.externalReference,
                    expires: true,
                    expiration_date_to: input.expiresAt.toISOString(),
                    payer: input.payerEmail ? { email: input.payerEmail } : undefined,
                    back_urls: input.backUrls,
                    ...(useAutoReturn ? { auto_return: "approved" } : {}),
                    notification_url: input.notificationUrl,
                }),
            });
            if (!response.ok) {
                return {
                    status: "OUTCOME_UNKNOWN",
                    message: `Mercado Pago respondió HTTP ${response.status}; no se puede asegurar si creó la preferencia.`,
                };
            }
            const data = await response.json();
            if (!data ||
                typeof data !== "object" ||
                !("id" in data) ||
                !("init_point" in data) ||
                (typeof data.id !== "string" && typeof data.id !== "number") ||
                typeof data.init_point !== "string") {
                return {
                    status: "OUTCOME_UNKNOWN",
                    message: "Mercado Pago devolvió una respuesta incompleta al crear la preferencia.",
                };
            }
            const checkoutUrl = new URL(data.init_point);
            if (checkoutUrl.protocol !== "https:" ||
                !(checkoutUrl.hostname === "mercadopago.com.mx" ||
                    checkoutUrl.hostname.endsWith(".mercadopago.com.mx") ||
                    checkoutUrl.hostname === "mercadopago.com" ||
                    checkoutUrl.hostname.endsWith(".mercadopago.com"))) {
                return {
                    status: "OUTCOME_UNKNOWN",
                    message: "Mercado Pago devolvió una URL de checkout no permitida.",
                };
            }
            return {
                status: "CREATED",
                session: {
                    provider: "MERCADO_PAGO",
                    preferenceId: String(data.id),
                    initPointUrl: checkoutUrl.toString(),
                    expiresAt: input.expiresAt,
                    externalReference: input.externalReference,
                },
            };
        }
        catch (err) {
            return {
                status: "OUTCOME_UNKNOWN",
                message: err instanceof Error ? err.message : "Error de red al crear checkout",
            };
        }
    }
    async getPayment(providerPaymentId, merchantConnectionRef, context) {
        const accessToken = await this.resolveAccessTokenForMerchant(merchantConnectionRef, context);
        const response = await fetch(`${this.baseUrl}/v1/payments/${encodeURIComponent(providerPaymentId)}`, {
            method: "GET",
            headers: {
                Authorization: `Bearer ${accessToken}`,
            },
        });
        if (!response.ok) {
            const text = await response.text();
            throw new Error(`Error consultando pago ${providerPaymentId} en Mercado Pago (${response.status}): ${text}`);
        }
        const rawText = await response.text();
        const data = JSON.parse(rawText);
        const statusMap = {
            approved: "APPROVED",
            pending: "PENDING",
            authorized: "PENDING",
            in_process: "PENDING",
            in_mediation: "IN_MEDIATION",
            rejected: "REJECTED",
            cancelled: "CANCELLED",
            refunded: "CANCELLED",
            charged_back: "IN_MEDIATION",
        };
        const verifiedCollectorId = data.collector_id ?? data.collector?.id;
        return {
            providerPaymentId: String(data.id),
            status: statusMap[data.status] ?? "PENDING",
            statusDetail: data.status_detail,
            amount: Number(data.transaction_amount).toFixed(2),
            currency: data.currency_id ?? "MXN",
            approvedAt: data.date_approved ? new Date(data.date_approved) : null,
            externalReference: data.external_reference ?? "",
            merchantId: verifiedCollectorId != null ? String(verifiedCollectorId) : "",
            rawPayloadHash: (0, node_crypto_1.createHash)("sha256").update(rawText).digest("hex"),
        };
    }
    async cancelCheckout(preferenceId, merchantConnectionRef, context) {
        let accessToken;
        try {
            accessToken = await this.resolveAccessTokenForMerchant(merchantConnectionRef, context);
        }
        catch (err) {
            return {
                status: "OUTCOME_UNKNOWN",
                message: err instanceof Error ? err.message : "Error resolviendo credenciales del payee.",
            };
        }
        try {
            // Mercado Pago expira una preferencia de Checkout Pro estableciendo expiration_date_to al instante actual
            const cancelledAt = new Date();
            const response = await fetch(`${this.baseUrl}/checkout/preferences/${encodeURIComponent(preferenceId)}`, {
                method: "PUT",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${accessToken}`,
                },
                body: JSON.stringify({
                    expires: true,
                    expiration_date_to: cancelledAt.toISOString(),
                }),
            });
            if (!response.ok) {
                const text = await response.text();
                if (response.status >= 400 && response.status < 500) {
                    return {
                        status: "REJECTED",
                        errorCode: `HTTP_${response.status}`,
                        message: text,
                    };
                }
                return {
                    status: "OUTCOME_UNKNOWN",
                    message: `HTTP_${response.status}: ${text}`,
                };
            }
            return {
                status: "CANCELLED",
                cancelledAt,
                preferenceId,
            };
        }
        catch (err) {
            return {
                status: "OUTCOME_UNKNOWN",
                message: err instanceof Error ? err.message : "Error de red al cancelar checkout",
            };
        }
    }
}
exports.MercadoPagoPaymentProviderAdapter = MercadoPagoPaymentProviderAdapter;
