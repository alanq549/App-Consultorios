import { afterAll, beforeAll, describe, expect, it } from "vitest";
import IORedis from "ioredis";
import { RedisDistributedRateLimiter } from "@/modules/appointments/infrastructure/rate-limiter/redis-distributed-rate-limiter";

// Never fall back to the application's REDIS_URL. Without a dedicated test endpoint, skip safely.
const redisUrl = process.env.TEST_REDIS_URL;
describe.skipIf(!redisUrl)("Distributed rate limiter Redis integration", () => {
  const redis = new IORedis(redisUrl!, { lazyConnect: true, maxRetriesPerRequest: 1, connectTimeout: 1500 });
  redis.on("error", () => {});
  const key = "test:guest-rate:" + Date.now() + ":" + Math.random();
  const limiter = new RedisDistributedRateLimiter({ redisClient: redis });
  let connected = false;
  beforeAll(async () => {
    const target = new URL(redisUrl!);
    if (target.protocol !== "redis:" && target.protocol !== "rediss:") {
      throw new Error("TEST_REDIS_URL debe usar redis:// o rediss://.");
    }
    const host = target.hostname.toLowerCase();
    const pinnedTestHost = process.env.TEST_REDIS_HOST?.trim().toLowerCase();
    if (!host.endsWith(".upstash.io") || !pinnedTestHost || host !== pinnedTestHost) {
      throw new Error("Redis integration bloqueada: el host debe coincidir con TEST_REDIS_HOST y ser un endpoint Upstash dedicado de test.");
    }
    await redis.connect();
    const response = await redis.ping();
    if (response !== "PONG") throw new Error("Redis test no respondió PONG.");
    connected = true;
  });
  afterAll(async () => {
    if (connected) { await redis.del(key); await redis.quit(); }
    else redis.disconnect();
  });

  it("applies the real Lua sliding window atomically under concurrency and returns Retry-After", async () => {
    const results = await Promise.all(Array.from({ length: 12 }, () => limiter.consume(key, 5, 60)));
    expect(results.filter((result) => result.allowed)).toHaveLength(5);
    const denied = results.filter((result) => !result.allowed);
    expect(denied).toHaveLength(7);
    for (const result of denied) expect(result.retryAfterSeconds).toBeGreaterThan(0);
    const next = await limiter.consume(key, 5, 60);
    expect(next).toMatchObject({ allowed: false, remaining: 0 });
    expect(next.retryAfterSeconds).toBeGreaterThan(0);

    // A 10-second-old event in a 60-second window must expire in about 50 seconds.
    await redis.del(key);
    const now = Date.now();
    await redis.zadd(key, now - 10_000, "seeded-oldest-event");
    const expectedWindow = await limiter.consume(key, 1, 60);
    expect(expectedWindow.allowed).toBe(false);
    expect(expectedWindow.retryAfterSeconds).toBeGreaterThanOrEqual(49);
    expect(expectedWindow.retryAfterSeconds).toBeLessThanOrEqual(50);
  });
});
