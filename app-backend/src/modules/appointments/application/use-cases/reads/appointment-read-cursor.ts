import crypto from "node:crypto";
import { getActiveHmacSecretVersion, getHmacSecretForVersion } from "../idempotency/payload-hasher";

export type AppointmentReadCursorDirection = "UPCOMING" | "HISTORY";

export interface AppointmentReadCursor {
  version: 1;
  direction: AppointmentReadCursorDirection;
  startsAt: Date;
  id: number;
}

export class InvalidAppointmentReadCursorError extends Error {
  constructor() {
    super("El cursor de citas es inválido o no corresponde a esta consulta.");
    this.name = "InvalidAppointmentReadCursorError";
  }
}

export function encodeAppointmentReadCursor(input: AppointmentReadCursor): string {
  const keyVersion = getActiveHmacSecretVersion();
  const payload = Buffer.from(JSON.stringify({
    version: input.version,
    keyVersion,
    direction: input.direction,
    startsAt: input.startsAt.toISOString(),
    id: input.id,
  }), "utf8");
  const signature = crypto.createHmac("sha256", getHmacSecretForVersion(keyVersion)).update(payload).digest();
  return `${payload.toString("base64url")}.${signature.toString("base64url")}`;
}

export function decodeAppointmentReadCursor(
  token: string,
  expectedDirection: AppointmentReadCursorDirection,
): AppointmentReadCursor {
  try {
    if (token.length > 512 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) throw new Error();
    const [payloadToken, signatureToken] = token.split(".");
    const payload = Buffer.from(payloadToken, "base64url");
    const suppliedSignature = Buffer.from(signatureToken, "base64url");
    if (
      payload.toString("base64url") !== payloadToken ||
      suppliedSignature.toString("base64url") !== signatureToken
    ) throw new Error();
    const parsed: unknown = JSON.parse(payload.toString("utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
    const value = parsed as Record<string, unknown>;
    if (!Number.isSafeInteger(value.keyVersion) || (value.keyVersion as number) < 1) throw new Error();
    const expectedSignature = crypto
      .createHmac("sha256", getHmacSecretForVersion(value.keyVersion as number))
      .update(payload)
      .digest();
    if (suppliedSignature.length !== expectedSignature.length || !crypto.timingSafeEqual(suppliedSignature, expectedSignature)) {
      throw new Error();
    }
    if (
      value.version !== 1 ||
      value.direction !== expectedDirection ||
      typeof value.startsAt !== "string" ||
      !Number.isSafeInteger(value.id) ||
      (value.id as number) < 1
    ) throw new Error();
    const startsAt = new Date(value.startsAt);
    if (!Number.isFinite(startsAt.getTime()) || startsAt.toISOString() !== value.startsAt) throw new Error();
    return { version: 1, direction: expectedDirection, startsAt, id: value.id as number };
  } catch {
    throw new InvalidAppointmentReadCursorError();
  }
}
