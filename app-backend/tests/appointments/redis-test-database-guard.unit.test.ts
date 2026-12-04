import { describe, expect, it } from "vitest";
import { assertIsolatedRedisTestTarget } from "@/shared/observability/assert-isolated-redis-test-target";

const url = "rediss://default:secret@redis-test-branch.upstash.io:6379";
const expectedHost = "redis-test-branch.upstash.io";
const applicationHost = "redis-app-branch.upstash.io";

describe("Redis integration target guard", () => {
  it("accepts a pinned test host distinct from the application host", () => {
    expect(assertIsolatedRedisTestTarget({ url, expectedHost, applicationHost })).toBe(expectedHost);
  });

  it("rejects the application Redis host even if pinned as test", () => {
    expect(() => assertIsolatedRedisTestTarget({
      url: url.replace(expectedHost, applicationHost),
      expectedHost: applicationHost,
      applicationHost,
    })).toThrow(/no puede compartir el host/);
  });

  it("accepts one shared free-plan instance only with explicit opt-in and a namespace", () => {
    expect(assertIsolatedRedisTestTarget({
      url,
      expectedHost,
      applicationHost: expectedHost,
      allowSharedInstance: true,
      testNamespace: "portfolio-ci",
    })).toBe(expectedHost);
    expect(() => assertIsolatedRedisTestTarget({
      url,
      expectedHost,
      applicationHost: expectedHost,
      allowSharedInstance: true,
    })).toThrow(/TEST_REDIS_NAMESPACE/);
  });

  it("fails closed when the app host or test pin is missing", () => {
    expect(() => assertIsolatedRedisTestTarget({ url, expectedHost })).toThrow(/REDIS_URL no está disponible/);
    expect(() => assertIsolatedRedisTestTarget({ url, applicationHost })).toThrow(/TEST_REDIS_HOST/);
  });
});
