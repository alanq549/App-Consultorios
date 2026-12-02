import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { MercadoPagoWebhookController } from "@/modules/payments/http/mercado-pago-webhook.controller";
import {
  createMercadoPagoConnectionSignature,
  parseMercadoPagoWebhookNotification,
  verifyMercadoPagoConnectionSignature,
  verifyMercadoPagoWebhookSignature,
} from "@/modules/payments/http/mercado-pago-webhook-signature";
import type { MercadoPagoWebhookProcessorPort } from "@/modules/payments/application/ports/mercado-pago-webhook-processor.port";

const secret = "test-webhook-secret-that-is-long-enough-32";
const requestId = "request-123";
const paymentId = "123456789";
const timestamp = "1730000000";

function signatureFor(id = paymentId) {
  const manifest = `id:${id.toLowerCase()};request-id:${requestId};ts:${timestamp};`;
  const signature = createHmac("sha256", secret).update(manifest).digest("hex");
  return `ts=${timestamp},v1=${signature}`;
}

describe("Mercado Pago webhook authentication", () => {
  it("verifies the documented HMAC manifest and rejects altered values", () => {
    expect(verifyMercadoPagoWebhookSignature(signatureFor(), requestId, paymentId, secret)).toBe(true);
    expect(verifyMercadoPagoWebhookSignature(signatureFor(), requestId, "123456788", secret)).toBe(false);
    expect(verifyMercadoPagoWebhookSignature(signatureFor(), "other-request", paymentId, secret)).toBe(false);
    expect(verifyMercadoPagoWebhookSignature(signatureFor(), requestId, paymentId, "weak")).toBe(false);
  });

  it("verifies that the routing connection id was minted by this backend", () => {
    const routeSignature = createMercadoPagoConnectionSignature("connection-1", secret);
    expect(verifyMercadoPagoConnectionSignature("connection-1", routeSignature, secret)).toBe(true);
    expect(verifyMercadoPagoConnectionSignature("connection-2", routeSignature, secret)).toBe(false);
  });

  it("extracts event, payment, request, and merchant connection identifiers", () => {
      const notification = parseMercadoPagoWebhookNotification({
      body: { id: "event-1", action: "payment.updated", data: { id: paymentId } },
      query: {},
      headers: { "x-request-id": requestId },
    } as never, {
      connectionId: "connection-1",
      connectionSignature: createMercadoPagoConnectionSignature("connection-1", secret),
    });

    expect(notification).toMatchObject({
      eventId: "connection-1:event-1",
      paymentId,
      requestId,
      connectionId: "connection-1",
      action: "payment.updated",
    });
    expect(notification?.payloadHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it("acknowledges only verified requests and does not invoke processing for invalid signatures", async () => {
    const processor: MercadoPagoWebhookProcessorPort = {
      process: vi.fn().mockResolvedValue({ duplicate: false, status: "PROCESSED" }),
    };
    const controller = new MercadoPagoWebhookController(processor);
    const status = vi.fn().mockReturnThis();
    const json = vi.fn();
    const next = vi.fn();
    const req = {
      body: { id: "event-1", action: "payment.updated", data: { id: paymentId } },
      params: {
        connectionId: "connection-1",
        connectionSignature: createMercadoPagoConnectionSignature("connection-1", secret),
      },
      query: {},
      headers: { "x-request-id": requestId },
      header: (name: string) => name === "x-signature" ? signatureFor() : undefined,
    };
    const originalSecret = process.env.MERCADOPAGO_WEBHOOK_SECRET;
    process.env.MERCADOPAGO_WEBHOOK_SECRET = secret;

    try {
      await controller.handle(req as never, { status, json } as never, next);
      expect(status).toHaveBeenCalledWith(200);
      expect(processor.process).toHaveBeenCalledOnce();

      const invalidReq = {
        ...req,
        header: () => "ts=1730000000,v1=" + "0".repeat(64),
      };
      await controller.handle(invalidReq as never, { status, json } as never, next);
      expect(status).toHaveBeenLastCalledWith(401);
      expect(processor.process).toHaveBeenCalledOnce();
    } finally {
      if (originalSecret === undefined) delete process.env.MERCADOPAGO_WEBHOOK_SECRET;
      else process.env.MERCADOPAGO_WEBHOOK_SECRET = originalSecret;
    }
  });
});
