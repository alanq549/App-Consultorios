import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const paymentsRoot = path.resolve(process.cwd(), "src/modules/payments");

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(fullPath);
    return entry.isFile() && entry.name.endsWith(".ts") ? [fullPath] : [];
  });
}

describe("Payments dependency boundaries", () => {
  it("keeps Prisma, Express, and shared/database out of domain and application", () => {
    const violations = ["domain", "application"].flatMap((layer) => {
      const layerDir = path.join(paymentsRoot, layer);
      return sourceFiles(layerDir).flatMap((file) => {
        const source = readFileSync(file, "utf8");
        const forbiddenImports = [
          ...source.matchAll(/(?:from\s*|import\s*\()\s*["']([^"']+)["']/g),
        ]
          .map((match) => match[1])
          .filter(
            (specifier) =>
              specifier === "@prisma/client" ||
              specifier === "express" ||
              specifier.includes("shared/database") ||
              specifier.includes("/infrastructure/"),
          );
        return forbiddenImports.map(
          (specifier) => `${path.relative(paymentsRoot, file)} imports ${specifier}`,
        );
      });
    });

    expect(violations).toEqual([]);
  });

  it("declares ports only under application/ports", () => {
    const misplacedPorts = sourceFiles(path.join(paymentsRoot, "application"))
      .filter((file) => !file.includes(`${path.sep}ports${path.sep}`))
      .flatMap((file) => {
        const source = readFileSync(file, "utf8");
        return [...source.matchAll(/export\s+interface\s+\w+Port\b/g)].map(
          () => path.relative(paymentsRoot, file),
        );
      });

    expect(misplacedPorts).toEqual([]);
  });

  it("keeps modules/appointments out of entire payments module", () => {
    const allPaymentsFiles = sourceFiles(paymentsRoot);
    const violations = allPaymentsFiles.flatMap((file) => {
      const source = readFileSync(file, "utf8");
      const forbiddenImports = [
        ...source.matchAll(/(?:from\s*|import\s*\()\s*["']([^"']+)["']/g),
      ]
        .map((match) => match[1])
        .filter(
          (specifier) =>
            specifier.includes("modules/appointments") ||
            specifier.includes("/appointments/"),
        );
      return forbiddenImports.map(
        (specifier) => `${path.relative(paymentsRoot, file)} imports ${specifier}`,
      );
    });

    expect(violations).toEqual([]);
  });
});
