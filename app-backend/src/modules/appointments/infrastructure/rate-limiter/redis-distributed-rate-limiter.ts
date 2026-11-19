import crypto from "crypto";
import {
  DistributedRateLimiterPort,
  RateLimitResult,
} from "@/modules/appointments/application/ports/distributed-rate-limiter.port";
import { RateLimiterUnavailableError } from "@/modules/appointments/domain/appointment-errors";
import type IORedis from "ioredis";

export interface RedisRateLimiterOptions {
  redisClient?: IORedis | null;
  /** Si true, simula falla del datastore para probar el comportamiento fail-closed */
  simulateFailure?: boolean;
  /** Solo para pruebas unitarias explícitas: permite usar almacenamiento en memoria */
  allowInMemoryFallback?: boolean;
}

/**
 * Script Lua atómico para rate limiting de ventana móvil en Redis (D0-2):
 * 1. Elimina eventos fuera de la ventana [0, windowStartMs].
 * 2. Verifica el conteo actual.
 * 3. Si count < limit: agrega el miembro único y renueva TTL (atómico).
 * 4. Si count >= limit: NO añade nada ni borra consumos concurrentes legítimos,
 *    y calcula retryAfter a partir del elemento más antiguo.
 */
const SLIDING_WINDOW_LUA_SCRIPT = `
local key = KEYS[1]
local nowMs = tonumber(ARGV[1])
local windowStartMs = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local windowSeconds = tonumber(ARGV[4])
local memberId = ARGV[5]

redis.call('ZREMRANGEBYSCORE', key, 0, windowStartMs)
local count = redis.call('ZCARD', key)

if count < limit then
  redis.call('ZADD', key, nowMs, memberId)
  redis.call('EXPIRE', key, windowSeconds + 60)
  return {1, limit - count - 1, 0}
else
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local oldestScore = windowStartMs
  if oldest and #oldest >= 2 then
    oldestScore = tonumber(oldest[2])
  end
  local windowMs = nowMs - windowStartMs
  local retryAfterMs = oldestScore + windowMs - nowMs
  local retryAfterSec = math.ceil(retryAfterMs / 1000)
  if retryAfterSec < 1 then
    retryAfterSec = 1
  end
  return {0, 0, retryAfterSec}
end
`;

export class RedisDistributedRateLimiter implements DistributedRateLimiterPort {
  private readonly redis: IORedis | null;
  private readonly inMemoryBuckets = new Map<string, number[]>();
  private readonly simulateFailure: boolean;
  private readonly allowInMemoryFallback: boolean;

  constructor(options: RedisRateLimiterOptions = {}) {
    this.redis = options.redisClient ?? null;
    this.simulateFailure = options.simulateFailure ?? false;
    this.allowInMemoryFallback = options.allowInMemoryFallback ?? false;
  }

  async consume(
    key: string,
    limit: number,
    windowSeconds: number,
  ): Promise<RateLimitResult> {
    if (this.simulateFailure) {
      throw new RateLimiterUnavailableError();
    }

    const nowMs = Date.now();
    const windowMs = windowSeconds * 1000;
    const windowStartMs = nowMs - windowMs;

    if (this.redis) {
      try {
        const memberId = `${nowMs}-${crypto.randomUUID()}`;
        const rawResult = (await this.redis.eval(
          SLIDING_WINDOW_LUA_SCRIPT,
          1,
          key,
          nowMs,
          windowStartMs,
          limit,
          windowSeconds,
          memberId,
        )) as [number, number, number];

        const [allowed, remaining, retryAfterSeconds] = rawResult;
        if (allowed === 1) {
          return {
            allowed: true,
            remaining,
          };
        }

        return {
          allowed: false,
          remaining: 0,
          retryAfterSeconds,
        };
      } catch (err) {
        if (err instanceof RateLimiterUnavailableError) throw err;
        throw new RateLimiterUnavailableError();
      }
    }

    // Si no hay cliente Redis y no se autorizó explícitamente el fallback de prueba: fail-closed 503
    if (!this.allowInMemoryFallback) {
      throw new RateLimiterUnavailableError(
        "El almacén distribuido de rate limiting (Redis) no está configurado o no está disponible.",
      );
    }

    // Fallback en memoria exclusivo para pruebas unitarias sin Redis
    const timestamps = (this.inMemoryBuckets.get(key) || []).filter((t) => t > windowStartMs);

    if (timestamps.length >= limit) {
      const oldest = timestamps[0];
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000));
      this.inMemoryBuckets.set(key, timestamps);
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds,
      };
    }

    timestamps.push(nowMs);
    this.inMemoryBuckets.set(key, timestamps);

    return {
      allowed: true,
      remaining: limit - timestamps.length,
    };
  }
}
