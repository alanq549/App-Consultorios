import { describe, expect, it } from "vitest";
import { safeOperationalErrorCode } from "@/shared/observability/safe-operational-error-code";

describe("safeOperationalErrorCode", () => {
  it("keeps only known Prisma and system codes", () => {
    expect(safeOperationalErrorCode({ code: "P2002", message: "secret" })).toBe("PRISMA_P2002");
    expect(safeOperationalErrorCode({ code: "ENOENT", message: "C:/private/cert.pdf" })).toBe("ENOENT");
  });

  it("replaces unknown or arbitrary provider errors without persisting their message", () => {
    expect(safeOperationalErrorCode({ code: "provider-secret", message: "token=secret" })).toBe("UNKNOWN_OPERATIONAL_ERROR");
    expect(safeOperationalErrorCode(new Error("arbitrary PII"))).toBe("UNKNOWN_OPERATIONAL_ERROR");
    expect(safeOperationalErrorCode(null, "UNKNOWN_FILE_ERROR")).toBe("UNKNOWN_FILE_ERROR");
  });
});
