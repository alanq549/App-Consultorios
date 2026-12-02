import type { NextFunction, Request, Response } from "express";
import type { MercadoPagoWebhookProcessorPort } from "../application/ports/mercado-pago-webhook-processor.port";
import {
  parseMercadoPagoWebhookNotification,
  verifyMercadoPagoConnectionSignature,
  verifyMercadoPagoWebhookSignature,
} from "./mercado-pago-webhook-signature";

export class MercadoPagoWebhookController {
  constructor(private readonly processor: MercadoPagoWebhookProcessorPort) {}

  handle = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const notification = parseMercadoPagoWebhookNotification(req, {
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
    if (
      !verifyMercadoPagoWebhookSignature(
        req.header("x-signature"),
        notification.requestId,
        notification.paymentId,
        secret,
      )
    ) {
      res.status(401).json({ success: false, message: "Firma de Mercado Pago inválida." });
      return;
    }
    if (
      !verifyMercadoPagoConnectionSignature(
        notification.connectionId,
        notification.connectionSignature,
        secret,
      )
    ) {
      res.status(401).json({ success: false, message: "Ruta de conexión Mercado Pago inválida." });
      return;
    }

    try {
      const result = await this.processor.process(notification);
      res.status(200).json({ success: true, ...result });
    } catch (error) {
      next(error);
    }
  };
}
