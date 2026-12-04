import { describe, expect, it } from "vitest";
import { backgroundWorkersEnabled } from "@/shared/observability/background-workers-enabled";

describe("backgroundWorkersEnabled", () => {
  it("defaults off in test runtime and on outside tests", () => {
    expect(backgroundWorkersEnabled({ NODE_ENV: "test" })).toBe(false);
    expect(backgroundWorkersEnabled({ VITEST: "true" })).toBe(false);
    expect(backgroundWorkersEnabled({ NODE_ENV: "development" })).toBe(true);
  });

  it("allows an explicit kill switch or opt-in", () => {
    expect(backgroundWorkersEnabled({ NODE_ENV: "production", WORKERS_ENABLED: "false" })).toBe(false);
    expect(backgroundWorkersEnabled({ NODE_ENV: "test", WORKERS_ENABLED: "true" })).toBe(true);
  });
});
