"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.InvalidAppointmentReadCursorError = void 0;
exports.encodeAppointmentReadCursor = encodeAppointmentReadCursor;
exports.decodeAppointmentReadCursor = decodeAppointmentReadCursor;
const node_crypto_1 = __importDefault(require("node:crypto"));
const payload_hasher_1 = require("../idempotency/payload-hasher");
class InvalidAppointmentReadCursorError extends Error {
    constructor() {
        super("El cursor de citas es inválido o no corresponde a esta consulta.");
        this.name = "InvalidAppointmentReadCursorError";
    }
}
exports.InvalidAppointmentReadCursorError = InvalidAppointmentReadCursorError;
function encodeAppointmentReadCursor(input) {
    const keyVersion = (0, payload_hasher_1.getActiveHmacSecretVersion)();
    const payload = Buffer.from(JSON.stringify({
        version: input.version,
        keyVersion,
        direction: input.direction,
        startsAt: input.startsAt.toISOString(),
        id: input.id,
    }), "utf8");
    const signature = node_crypto_1.default.createHmac("sha256", (0, payload_hasher_1.getHmacSecretForVersion)(keyVersion)).update(payload).digest();
    return `${payload.toString("base64url")}.${signature.toString("base64url")}`;
}
function decodeAppointmentReadCursor(token, expectedDirection) {
    try {
        if (token.length > 512 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))
            throw new Error();
        const [payloadToken, signatureToken] = token.split(".");
        const payload = Buffer.from(payloadToken, "base64url");
        const suppliedSignature = Buffer.from(signatureToken, "base64url");
        if (payload.toString("base64url") !== payloadToken ||
            suppliedSignature.toString("base64url") !== signatureToken)
            throw new Error();
        const parsed = JSON.parse(payload.toString("utf8"));
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
            throw new Error();
        const value = parsed;
        if (!Number.isSafeInteger(value.keyVersion) || value.keyVersion < 1)
            throw new Error();
        const expectedSignature = node_crypto_1.default
            .createHmac("sha256", (0, payload_hasher_1.getHmacSecretForVersion)(value.keyVersion))
            .update(payload)
            .digest();
        if (suppliedSignature.length !== expectedSignature.length || !node_crypto_1.default.timingSafeEqual(suppliedSignature, expectedSignature)) {
            throw new Error();
        }
        if (value.version !== 1 ||
            value.direction !== expectedDirection ||
            typeof value.startsAt !== "string" ||
            !Number.isSafeInteger(value.id) ||
            value.id < 1)
            throw new Error();
        const startsAt = new Date(value.startsAt);
        if (!Number.isFinite(startsAt.getTime()) || startsAt.toISOString() !== value.startsAt)
            throw new Error();
        return { version: 1, direction: expectedDirection, startsAt, id: value.id };
    }
    catch {
        throw new InvalidAppointmentReadCursorError();
    }
}
