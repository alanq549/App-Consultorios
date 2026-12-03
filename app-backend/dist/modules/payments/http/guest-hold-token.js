"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.validateGuestHoldTokenConfiguration = validateGuestHoldTokenConfiguration;
exports.deriveGuestHoldToken = deriveGuestHoldToken;
exports.hashGuestHoldToken = hashGuestHoldToken;
exports.guestHoldTokenMatchesHash = guestHoldTokenMatchesHash;
exports.getGuestHoldTokenCandidates = getGuestHoldTokenCandidates;
const node_crypto_1 = require("node:crypto");
const KEY_BYTES = 32;
function parseKeyring() {
    const rawKeys = process.env.BOOKING_HOLD_GUEST_TOKEN_KEYS;
    if (!rawKeys) {
        throw new Error("Falta BOOKING_HOLD_GUEST_TOKEN_KEYS; los tokens de BookingHold guest requieren un keyring dedicado.");
    }
    let parsed;
    try {
        parsed = JSON.parse(rawKeys);
    }
    catch {
        throw new Error("BOOKING_HOLD_GUEST_TOKEN_KEYS debe ser un objeto JSON versionado.");
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("BOOKING_HOLD_GUEST_TOKEN_KEYS debe ser un objeto JSON versionado.");
    }
    const keys = new Map();
    for (const [rawVersion, rawKey] of Object.entries(parsed)) {
        const version = Number(rawVersion);
        if (!Number.isSafeInteger(version) ||
            version < 1 ||
            String(version) !== rawVersion ||
            typeof rawKey !== "string") {
            throw new Error("BOOKING_HOLD_GUEST_TOKEN_KEYS contiene una versión o clave inválida.");
        }
        const decodedKey = Buffer.from(rawKey, "base64url");
        if (keys.has(version) ||
            [...keys.values()].includes(rawKey) ||
            decodedKey.length !== KEY_BYTES ||
            new Set(decodedKey).size < 16 ||
            decodedKey.toString("base64url") !== rawKey) {
            throw new Error(`La clave de versión ${rawVersion} debe ser una clave CSPRNG de 32 bytes codificada en base64url sin padding.`);
        }
        keys.set(version, rawKey);
    }
    const rawActiveVersion = process.env.BOOKING_HOLD_GUEST_TOKEN_ACTIVE_VERSION;
    const activeVersion = rawActiveVersion === undefined ? NaN : Number(rawActiveVersion);
    if (!Number.isSafeInteger(activeVersion) ||
        String(activeVersion) !== rawActiveVersion ||
        !keys.has(activeVersion)) {
        throw new Error("BOOKING_HOLD_GUEST_TOKEN_ACTIVE_VERSION debe identificar una clave configurada.");
    }
    return { activeVersion, keys };
}
function validateGuestHoldTokenConfiguration() {
    if (process.env.NODE_ENV === "test" &&
        !process.env.BOOKING_HOLD_GUEST_TOKEN_KEYS &&
        !process.env.BOOKING_HOLD_GUEST_TOKEN_ACTIVE_VERSION) {
        return;
    }
    parseKeyring();
}
function deriveGuestHoldToken(tenantId, idempotencyKey, key, version) {
    const signature = (0, node_crypto_1.createHmac)("sha256", Buffer.from(key, "base64url"))
        .update(`${tenantId}:${idempotencyKey}`)
        .digest("hex");
    return version === 1 ? signature : `v${version}.${signature}`;
}
function hashGuestHoldToken(token) {
    return (0, node_crypto_1.createHash)("sha256").update(token, "utf8").digest("hex");
}
function guestHoldTokenMatchesHash(token, expectedHash) {
    const actual = Buffer.from(hashGuestHoldToken(token), "hex");
    const expected = Buffer.from(expectedHash, "hex");
    return actual.length === expected.length && (0, node_crypto_1.timingSafeEqual)(actual, expected);
}
function getGuestHoldTokenCandidates(tenantId, idempotencyKey) {
    const keyring = parseKeyring();
    const activeKey = keyring.keys.get(keyring.activeVersion);
    if (!activeKey) {
        throw new Error("La versión activa del keyring de BookingHold guest no está configurada.");
    }
    const candidates = [...keyring.keys.entries()].map(([version, key]) => deriveGuestHoldToken(tenantId, idempotencyKey, key, version));
    return {
        activeToken: deriveGuestHoldToken(tenantId, idempotencyKey, activeKey, keyring.activeVersion),
        candidates,
    };
}
