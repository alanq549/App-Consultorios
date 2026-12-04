import { afterAll, beforeAll, describe, expect, it } from "vitest";
import IORedis from "ioredis";
import { RedisDistributedRateLimiter } from "@/modules/appointments/infrastructure/rate-limiter/redis-distributed-rate-limiter";
import { assertIsolatedRedisTestTarget } from "@/shared/observability/assert-isolated-redis-test-target";

// Never fall back to the application's REDIS_URL. Without a dedicated test endpoint, skip safely.
const enabled = process.env.RUN_REDIS_INTEGRATION === "1";
const allowSharedRedis = process.env.TEST_REDIS_ALLOW_SHARED_INSTANCE === "true";
const redisUrl = enabled ? process.env.TEST_REDIS_URL ?? (allowSharedRedis ? process.env.REDIS_URL : undefined) : undefined;
const testNamespace = process.env.TEST_REDIS_NAMESPACE?.trim();
if (enabled && (!redisUrl || (allowSharedRedis && !testNamespace))) throw new Error("RUN_REDIS_INTEGRATION=1 requiere TEST_REDIS_URL; Redis compartido requiere TEST_REDIS_ALLOW_SHARED_INSTANCE=true y TEST_REDIS_NAMESPACE.");
describe.skipIf(!enabled)("Distributed rate limiter Redis integration", () => {
  const redis = new IORedis(redisUrl ?? "redis://disabled:disabled@localhost:6379", { lazyConnect: true, maxRetriesPerRequest: 1, connectTimeout: 1500 });
  redis.on("error", () => {});
  const key = `test:${testNamespace ?? "isolated"}:guest-rate:${Date.now()}:${Math.random()}`;
  const limiter = new RedisDistributedRateLimiter({ redisClient: redis });
  let connected = false;
  beforeAll(async () => {
    assertIsolatedRedisTestTarget({
      url: redisUrl!,
      expectedHost: process.env.TEST_REDIS_HOST,
      applicationHost: process.env.APP_REDIS_HOST_FOR_TEST_GUARD,
      allowSharedInstance: allowSharedRedis,
      testNamespace,
    });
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
