import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const appointmentsRoot = path.resolve(process.cwd(), "src/modules/appointments");
const reviewsRoot = path.resolve(process.cwd(), "src/modules/reviews");

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(fullPath);
    return entry.isFile() && entry.name.endsWith(".ts") ? [fullPath] : [];
  });
}

describe("Appointments dependency boundaries", () => {
  it("keeps Prisma and shared/database out of domain and application", () => {
    const violations = ["domain", "application"].flatMap((layer) =>
      sourceFiles(path.join(appointmentsRoot, layer)).flatMap((file) => {
        const source = readFileSync(file, "utf8");
        const forbiddenImports = [...source.matchAll(/(?:from\s*|import\s*\()\s*["']([^"']+)["']/g)]
          .map((match) => match[1])
          .filter((specifier) => specifier === "@prisma/client" || specifier.includes("shared/database") || specifier.includes("/infrastructure/"));
        return forbiddenImports.map((specifier) => `${path.relative(appointmentsRoot, file)} imports ${specifier}`);
      }),
    );

    expect(violations).toEqual([]);
  });

  it("declares ports only under application/ports", () => {
    const misplacedPorts = sourceFiles(path.join(appointmentsRoot, "application"))
      .filter((file) => !file.includes(`${path.sep}ports${path.sep}`))
      .flatMap((file) => {
        const source = readFileSync(file, "utf8");
        return [...source.matchAll(/export\s+interface\s+\w+Port\b/g)]
          .map(() => path.relative(appointmentsRoot, file));
      });

    expect(misplacedPorts).toEqual([]);
  });

  it("keeps Reviews off direct Appointment Prisma access and relations", () => {
    const violations = sourceFiles(reviewsRoot).flatMap((file) => {
      const source = readFileSync(file, "utf8");
      const issues: string[] = [];
      if (source.includes("prisma.appointment")) {
        issues.push("direct prisma.appointment query");
      }
      if (/\bappointment\s*:/.test(source)) {
        issues.push("relational query/join on appointment");
      }
      return issues.map((issue) => `${path.relative(reviewsRoot, file)}: ${issue}`);
    });

    expect(violations).toEqual([]);
  });
});
