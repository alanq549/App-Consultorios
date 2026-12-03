"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MercadoPagoWebhookController = void 0;
const mercado_pago_webhook_signature_1 = require("./mercado-pago-webhook-signature");
class MercadoPagoWebhookController {
    constructor(processor) {
        this.processor = processor;
        this.handle = async (req, res, next) => {
            const notification = (0, mercado_pago_webhook_signature_1.parseMercadoPagoWebhookNotification)(req, {
                connectionId: req.params.connectionId,
                connectionSignature: req.params.connectionSignature,
            });
            if (!notification) {
                res.status(400).json({ success: false, message: "Notificación de Mercado Pago inválida." });
                return;
            }
            const secret = process.env.MERCADOPAGO_WEBHOOK_SECRET?.trim();
            if (!secret) {
                res.status(503).json({ success: false, message: "Webhook de pagos no está configurado." });
                return;
            }
            if (secret.length < 32) {
                res.status(503).json({ success: false, message: "La firma secreta de pagos no tiene el formato esperado." });
                return;
            }
            if (!(0, mercado_pago_webhook_signature_1.verifyMercadoPagoWebhookSignature)(req.header("x-signature"), notification.requestId, notification.paymentId, secret)) {
                res.status(401).json({ success: false, message: "Firma de Mercado Pago inválida." });
                return;
            }
            if (!(0, mercado_pago_webhook_signature_1.verifyMercadoPagoConnectionSignature)(notification.connectionId, notification.connectionSignature, secret)) {
                res.status(401).json({ success: false, message: "Ruta de conexión Mercado Pago inválida." });
                return;
            }
            try {
                const result = await this.processor.process(notification);
                res.status(200).json({ success: true, ...result });
            }
            catch (error) {
                next(error);
            }
        };
    }
}
exports.MercadoPagoWebhookController = MercadoPagoWebhookController;
