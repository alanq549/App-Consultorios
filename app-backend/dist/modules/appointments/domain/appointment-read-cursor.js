"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.InvalidAppointmentReadCursorError = void 0;
exports.encodeAppointmentReadCursor = encodeAppointmentReadCursor;
exports.decodeAppointmentReadCursor = decodeAppointmentReadCursor;
class InvalidAppointmentReadCursorError extends Error {
    constructor() {
        super("El cursor de citas es inválido o no corresponde a esta consulta.");
        this.name = "InvalidAppointmentReadCursorError";
    }
}
exports.InvalidAppointmentReadCursorError = InvalidAppointmentReadCursorError;
function encodeAppointmentReadCursor(input) {
    return Buffer.from(JSON.stringify({
        version: input.version,
        direction: input.direction,
        startsAt: input.startsAt.toISOString(),
        id: input.id,
    }), "utf8").toString("base64url");
}
function decodeAppointmentReadCursor(token, expectedDirection) {
    try {
        if (token.length > 512 || !/^[A-Za-z0-9_-]+$/.test(token))
            throw new Error();
        const bytes = Buffer.from(token, "base64url");
        if (bytes.toString("base64url") !== token)
            throw new Error();
        const parsed = JSON.parse(bytes.toString("utf8"));
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
            throw new Error();
        const value = parsed;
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
