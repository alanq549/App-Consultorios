export const OUTBOX_MAX_ATTEMPTS_PER_GENERATION = 10;
export const OUTBOX_MAX_REDRIVES = 3;
export const OUTBOX_BATCH_SIZE = 50;
export const OUTBOX_LEASE_MS = 60_000;
export const OUTBOX_LEASE_RENEW_MS = 20_000;
export const OUTBOX_DELIVERED_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
export const OUTBOX_DEAD_RETENTION_MS = 180 * 24 * 60 * 60 * 1000;

export function outboxEqualJitterDelayMs(attemptNumber: number, random = Math.random): number {
  if (!Number.isSafeInteger(attemptNumber) || attemptNumber < 1) {
    throw new RangeError("attemptNumber debe ser un entero positivo");
  }
  const cap = Math.min(1_000 * 2 ** (attemptNumber - 1), 60 * 60 * 1000);
  return cap / 2 + random() * cap / 2;
}
