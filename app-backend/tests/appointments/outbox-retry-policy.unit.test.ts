import { describe, expect, it } from "vitest";
import { OUTBOX_MAX_ATTEMPTS_PER_GENERATION, OUTBOX_MAX_REDRIVES, outboxEqualJitterDelayMs } from "@/modules/appointments/domain/outbox-retry-policy";

describe("outbox retry policy", () => {
  it("uses equal jitter between half and all of the exponential cap", () => {
    expect(outboxEqualJitterDelayMs(1, () => 0)).toBe(500);
    expect(outboxEqualJitterDelayMs(1, () => 1)).toBe(1_000);
    expect(outboxEqualJitterDelayMs(10, () => 1)).toBe(512_000);
    expect(outboxEqualJitterDelayMs(20, () => 1)).toBe(3_600_000);
  });

  it("rejects a non-positive attempt number and keeps the approved attempt/redrive budgets", () => {
    expect(() => outboxEqualJitterDelayMs(0)).toThrow(RangeError);
    expect(OUTBOX_MAX_ATTEMPTS_PER_GENERATION).toBe(10);
    expect(OUTBOX_MAX_REDRIVES).toBe(3);
  });
});
