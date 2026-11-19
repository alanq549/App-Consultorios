import crypto from "crypto";
import { describe, expect, it } from "vitest";
import { validateIdempotencyKey } from "@/modules/appointments/application/use-cases/idempotency/idempotency-key-validator";
import {
  IdempotencyKeyRequiredError,
  InvalidIdempotencyKeyError,
} from "@/modules/appointments/domain/appointment-errors";

describe("Protocolo de Idempotency-Key (D0-2)", () => {
  it("acepta una clave válida de 32 bytes CSPRNG codificada en base64url sin padding (43 caracteres)", () => {
    const rawKey = crypto.randomBytes(32).toString("base64url");
    expect(rawKey.length).toBe(43);

    const result = validateIdempotencyKey(rawKey);

    expect(result.rawKey).toBe(rawKey);
    expect(result.keyBuffer.length).toBe(32);
    expect(result.keyHash).toHaveLength(64); // SHA-256 hex string

    // Comprobar determinismo del hash
    const expectedHash = crypto.createHash("sha256").update(Buffer.from(rawKey, "base64url")).digest("hex");
    expect(result.keyHash).toBe(expectedHash);
  });

  it("rechaza si el encabezado está ausente, vacío o es indefinido", () => {
    expect(() => validateIdempotencyKey(undefined)).toThrow(IdempotencyKeyRequiredError);
    expect(() => validateIdempotencyKey(null)).toThrow(IdempotencyKeyRequiredError);
    expect(() => validateIdempotencyKey("")).toThrow(IdempotencyKeyRequiredError);
    expect(() => validateIdempotencyKey("   ")).toThrow(IdempotencyKeyRequiredError);
  });

  it("rechaza si la clave tiene caracteres no permitidos en base64url", () => {
    const invalidCharsKey = "abcde+fghij/klmnopqrstuvwxyz012345678901234";
    expect(() => validateIdempotencyKey(invalidCharsKey)).toThrow(InvalidIdempotencyKeyError);
  });

  it("rechaza si la clave incluye padding ('=')", () => {
    const paddedKey = crypto.randomBytes(32).toString("base64"); // con padding o + /
    expect(() => validateIdempotencyKey(paddedKey)).toThrow(InvalidIdempotencyKeyError);
  });

  it("rechaza si la clave no tiene exactamente 32 bytes decodificados", () => {
    // 16 bytes = 22 caracteres
    const shortKey = crypto.randomBytes(16).toString("base64url");
    expect(() => validateIdempotencyKey(shortKey)).toThrow(InvalidIdempotencyKeyError);

    // 64 bytes = 86 caracteres
    const longKey = crypto.randomBytes(64).toString("base64url");
    expect(() => validateIdempotencyKey(longKey)).toThrow(InvalidIdempotencyKeyError);
  });
});

