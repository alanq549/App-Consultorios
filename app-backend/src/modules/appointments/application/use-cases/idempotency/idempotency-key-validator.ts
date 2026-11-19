import crypto from "crypto";
import {
  IdempotencyKeyRequiredError,
  InvalidIdempotencyKeyError,
} from "@/modules/appointments/domain/appointment-errors";

export interface ValidatedIdempotencyKey {
  rawKey: string;
  keyBuffer: Buffer;
  keyHash: string; // SHA-256 hex
}

const BASE64URL_32BYTES_REGEX = /^[A-Za-z0-9_-]{43}$/;

/**
 * Valida el encabezado `Idempotency-Key` según el protocolo D0-2:
 * 1. Obligatorio.
 * 2. 32 bytes generados mediante CSPRNG codificados como base64url sin padding (43 caracteres).
 * 3. Exactamente 32 bytes decodificados.
 * 4. Verificación de re-encoding canónico estricto.
 * 5. Genera SHA-256 (`keyHash`) para persistencia segura (nunca persistir la key en claro).
 */
export function validateIdempotencyKey(keyHeader: unknown): ValidatedIdempotencyKey {
  if (typeof keyHeader !== "string" || keyHeader.trim().length === 0) {
    throw new IdempotencyKeyRequiredError();
  }

  const rawKey = keyHeader.trim();

  if (!BASE64URL_32BYTES_REGEX.test(rawKey)) {
    throw new InvalidIdempotencyKeyError();
  }

  const keyBuffer = Buffer.from(rawKey, "base64url");

  if (keyBuffer.length !== 32) {
    throw new InvalidIdempotencyKeyError();
  }

  // Comprobación de re-encoding canónico
  const reEncoded = keyBuffer.toString("base64url");
  if (reEncoded !== rawKey) {
    throw new InvalidIdempotencyKeyError();
  }

  const keyHash = crypto.createHash("sha256").update(keyBuffer).digest("hex");

  return {
    rawKey,
    keyBuffer,
    keyHash,
  };
}
