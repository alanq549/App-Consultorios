import type { MercadoPagoWebhookNotification } from "../../http/mercado-pago-webhook-signature";

export interface MercadoPagoWebhookProcessorPort {
  process(notification: MercadoPagoWebhookNotification): Promise<{
    duplicate: boolean;
    status: "PROCESSED" | "RECONCILIATION_REQUIRED";
  }>;
}
