"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.validateIdempotencyKey = validateIdempotencyKey;
const crypto_1 = __importDefault(require("crypto"));
const appointment_errors_1 = require("@/modules/appointments/domain/appointment-errors");
const BASE64URL_32BYTES_REGEX = /^[A-Za-z0-9_-]{43}$/;
/**
 * Valida el encabezado `Idempotency-Key` según el protocolo D0-2:
 * 1. Obligatorio.
 * 2. 32 bytes generados mediante CSPRNG codificados como base64url sin padding (43 caracteres).
 * 3. Exactamente 32 bytes decodificados.
 * 4. Verificación de re-encoding canónico estricto.
 * 5. Genera SHA-256 (`keyHash`) para persistencia segura (nunca persistir la key en claro).
 */
function validateIdempotencyKey(keyHeader) {
    if (typeof keyHeader !== "string" || keyHeader.trim().length === 0) {
        throw new appointment_errors_1.IdempotencyKeyRequiredError();
    }
    const rawKey = keyHeader.trim();
    if (!BASE64URL_32BYTES_REGEX.test(rawKey)) {
        throw new appointment_errors_1.InvalidIdempotencyKeyError();
    }
    const keyBuffer = Buffer.from(rawKey, "base64url");
    if (keyBuffer.length !== 32) {
        throw new appointment_errors_1.InvalidIdempotencyKeyError();
    }
    // Comprobación de re-encoding canónico
    const reEncoded = keyBuffer.toString("base64url");
    if (reEncoded !== rawKey) {
        throw new appointment_errors_1.InvalidIdempotencyKeyError();
    }
    const keyHash = crypto_1.default.createHash("sha256").update(keyBuffer).digest("hex");
    return {
        rawKey,
        keyBuffer,
        keyHash,
    };
}
