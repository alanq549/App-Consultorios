import { describe, expect, it } from "vitest";
import path from "node:path";
import { resolveFileStorageRoot } from "@/core/storage/upload";

describe("resolveFileStorageRoot", () => {
  it("keeps the local public directory as the default", () => {
    expect(resolveFileStorageRoot({}, "C:/workspace/backend")).toBe(path.resolve("C:/workspace/backend/public"));
  });

  it("supports an explicit persistent mount without changing callers", () => {
    expect(resolveFileStorageRoot({ FILE_STORAGE_ROOT: "D:/portfolio-data/uploads" })).toBe(path.resolve("D:/portfolio-data/uploads"));
  });
});
