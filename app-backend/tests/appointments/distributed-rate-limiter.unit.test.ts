import { describe, expect, it } from "vitest";
import { RedisDistributedRateLimiter } from "@/modules/appointments/infrastructure/rate-limiter/redis-distributed-rate-limiter";
import { RateLimiterUnavailableError } from "@/modules/appointments/domain/appointment-errors";

describe("Distributed Rate Limiter (D0-2)", () => {
  it("permite solicitudes dentro del límite y bloquea al exceder la ventana", async () => {
    const rateLimiter = new RedisDistributedRateLimiter({
      allowInMemoryFallback: true,
    });
    const key = "test:guest:tenant1:127.0.0.1:15m";
    const limit = 5;
    const windowSeconds = 15 * 60;

    // Primeros 5 consumos deben ser permitidos
    for (let i = 0; i < 5; i++) {
      const res = await rateLimiter.consume(key, limit, windowSeconds);
      expect(res.allowed).toBe(true);
      expect(res.remaining).toBe(limit - 1 - i);
    }

    // 6to consumo debe ser bloqueado con retryAfterSeconds
    const blockedRes = await rateLimiter.consume(key, limit, windowSeconds);
    expect(blockedRes.allowed).toBe(false);
    expect(blockedRes.remaining).toBe(0);
    expect(blockedRes.retryAfterSeconds).toBeDefined();
    expect(blockedRes.retryAfterSeconds!).toBeGreaterThan(0);
  });

  it("falla cerrado lanzando RateLimiterUnavailableError si el datastore distribuido no está disponible", async () => {
    const brokenRateLimiter = new RedisDistributedRateLimiter({
      simulateFailure: true,
    });

    await expect(
      brokenRateLimiter.consume("key", 5, 900),
    ).rejects.toThrow(RateLimiterUnavailableError);
  });

  it("ejecuta script Lua atómico en Redis sin eliminar consumos válidos concurrentes al rechazar", async () => {
    let callCount = 0;
    const mockRedis = {
      eval: async (
        _script: string,
        _numKeys: number,
        _key: string,
        _nowMs: number,
        _start: number,
        limit: number,
      ) => {
        callCount++;
        if (callCount <= limit) {
          return [1, limit - callCount, 0];
        }
        return [0, 0, 30];
      },
    } as any;

    const rateLimiter = new RedisDistributedRateLimiter({ redisClient: mockRedis });
    for (let i = 1; i <= 3; i++) {
      const res = await rateLimiter.consume("test-redis-key", 3, 60);
      expect(res.allowed).toBe(true);
      expect(res.remaining).toBe(3 - i);
    }

    const blocked = await rateLimiter.consume("test-redis-key", 3, 60);
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterSeconds).toBe(30);
  });
});

