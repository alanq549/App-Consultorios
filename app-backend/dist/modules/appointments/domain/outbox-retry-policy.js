"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.OUTBOX_DEAD_RETENTION_MS = exports.OUTBOX_DELIVERED_RETENTION_MS = exports.OUTBOX_LEASE_RENEW_MS = exports.OUTBOX_LEASE_MS = exports.OUTBOX_BATCH_SIZE = exports.OUTBOX_MAX_REDRIVES = exports.OUTBOX_MAX_ATTEMPTS_PER_GENERATION = void 0;
exports.outboxEqualJitterDelayMs = outboxEqualJitterDelayMs;
exports.OUTBOX_MAX_ATTEMPTS_PER_GENERATION = 10;
exports.OUTBOX_MAX_REDRIVES = 3;
exports.OUTBOX_BATCH_SIZE = 50;
exports.OUTBOX_LEASE_MS = 60000;
exports.OUTBOX_LEASE_RENEW_MS = 20000;
exports.OUTBOX_DELIVERED_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
exports.OUTBOX_DEAD_RETENTION_MS = 180 * 24 * 60 * 60 * 1000;
function outboxEqualJitterDelayMs(attemptNumber, random = Math.random) {
    if (!Number.isSafeInteger(attemptNumber) || attemptNumber < 1) {
        throw new RangeError("attemptNumber debe ser un entero positivo");
    }
    const cap = Math.min(1000 * 2 ** (attemptNumber - 1), 60 * 60 * 1000);
    return cap / 2 + random() * cap / 2;
}
