const PRISMA_ERROR_CODES = new Set([
  "P1000", "P1001", "P1002", "P1008", "P1017", "P2002", "P2003",
  "P2021", "P2022", "P2025", "P2034",
]);

const SYSTEM_ERROR_CODES = new Set([
  "EACCES", "ECONNRESET", "ECONNREFUSED", "EPIPE", "ENOENT", "ETIMEDOUT", "EIO",
]);

/** Return only stable, allowlisted infrastructure codes. Never return error messages or metadata. */
export function safeOperationalErrorCode(error: unknown, fallback = "UNKNOWN_OPERATIONAL_ERROR"): string {
  if (!error || typeof error !== "object") return fallback;
  const code = (error as { code?: unknown }).code;
  if (typeof code !== "string") return fallback;
  if (code.startsWith("PRISMA_") && PRISMA_ERROR_CODES.has(code.slice("PRISMA_".length))) return code;
  if (PRISMA_ERROR_CODES.has(code)) return `PRISMA_${code}`;
  if (SYSTEM_ERROR_CODES.has(code)) return code;
  return fallback;
}
