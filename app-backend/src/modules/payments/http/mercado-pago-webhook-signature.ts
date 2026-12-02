import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { Request } from "express";

export interface MercadoPagoWebhookNotification {
  eventId: string;
  paymentId: string;
  requestId: string;
  action: string;
  connectionId: string;
  connectionSignature: string;
  payloadHash: string;
}

function firstString(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isSafeInteger(value)) return String(value);
  return null;
}

export function parseMercadoPagoWebhookNotification(
  request: Pick<Request, "body" | "query" | "headers">,
  route: { connectionId: string; connectionSignature: string },
): MercadoPagoWebhookNotification | null {
  const body = request.body && typeof request.body === "object" ? request.body : {};
  const data = body.data && typeof body.data === "object" ? body.data : {};
  const paymentId =
    firstString(request.query["data.id"]) ??
    firstString(request.query.id) ??
    firstString(data.id);
  const requestId = firstString(request.headers["x-request-id"]);
  const connectionId = firstString(route.connectionId);
  const connectionSignature = firstString(route.connectionSignature);
  const action = firstString(body.action) ?? firstString(request.query.action) ?? "payment.updated";
  const eventId = firstString(body.id) ?? requestId;

  if (!paymentId || !requestId || !connectionId || !connectionSignature || !eventId) return null;
  if (!/^\d+$/.test(paymentId)) return null;

  return {
    eventId: `${connectionId}:${eventId}`,
    paymentId,
    requestId,
    action,
    connectionId,
    connectionSignature,
    payloadHash: createHash("sha256").update(JSON.stringify(body)).digest("hex"),
  };
}

export function createMercadoPagoConnectionSignature(connectionId: string, secret: string): string {
  return createHmac("sha256", secret).update(`connection_id:${connectionId};`).digest("hex");
}

export function verifyMercadoPagoConnectionSignature(
  connectionId: string,
  connectionSignature: string,
  secret: string,
): boolean {
  if (!connectionId || !/^[a-f0-9]{64}$/i.test(connectionSignature)) return false;
  const expected = Buffer.from(createMercadoPagoConnectionSignature(connectionId, secret), "hex");
  const received = Buffer.from(connectionSignature, "hex");
  return received.length === expected.length && timingSafeEqual(received, expected);
}

export function verifyMercadoPagoWebhookSignature(
  signatureHeader: string | undefined,
  requestId: string,
  paymentId: string,
  secret: string,
): boolean {
  if (!signatureHeader || !requestId || !paymentId || secret.length < 32) return false;

  const parts = new Map(
    signatureHeader.split(",").map((part) => {
      const separator = part.indexOf("=");
      return separator < 0
        ? [part.trim(), ""]
        : [part.slice(0, separator).trim(), part.slice(separator + 1).trim()];
    }),
  );
  const timestamp = parts.get("ts");
  const signature = parts.get("v1");
  if (!timestamp || !/^\d+$/.test(timestamp) || !signature || !/^[a-f0-9]{64}$/i.test(signature)) {
    return false;
  }

  const manifest = `id:${paymentId.toLowerCase()};request-id:${requestId};ts:${timestamp};`;
  const expected = createHmac("sha256", secret).update(manifest).digest();
  const received = Buffer.from(signature, "hex");
  return received.length === expected.length && timingSafeEqual(received, expected);
}
