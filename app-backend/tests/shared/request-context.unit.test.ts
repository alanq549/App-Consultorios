import { describe, expect, it } from "vitest";
import { currentRequestId, requestContextMiddleware } from "@/shared/observability/request-context";

describe("request context", () => {
  it("does not leak a request id outside an async request scope", () => {
    expect(currentRequestId()).toBeUndefined();
  });

  it("reuses a bounded safe request id and returns it to the caller", () => {
    const headers: Record<string, string> = {};
    let scopedId: string | undefined;
    requestContextMiddleware(
      { header: () => "portfolio_req-01" } as never,
      { setHeader: (name: string, value: string) => { headers[name] = value; } } as never,
      () => { scopedId = currentRequestId(); },
    );
    expect(scopedId).toBe("portfolio_req-01");
    expect(headers["X-Request-Id"]).toBe("portfolio_req-01");
    expect(currentRequestId()).toBeUndefined();
  });

  it("replaces unsafe user supplied request ids", () => {
    const headers: Record<string, string> = {};
    requestContextMiddleware(
      { header: () => "token=secret\n" } as never,
      { setHeader: (name: string, value: string) => { headers[name] = value; } } as never,
      () => undefined,
    );
    expect(headers["X-Request-Id"]).toMatch(/^[0-9a-f-]{36}$/i);
  });
});
