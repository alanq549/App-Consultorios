export function assertIsolatedRedisTestTarget(input: {
  url: string;
  expectedHost?: string;
  applicationHost?: string;
  allowSharedInstance?: boolean;
  testNamespace?: string;
}): string {
  const url = new URL(input.url);
  if (url.protocol !== "redis:" && url.protocol !== "rediss:") {
    throw new Error("La URL de Redis de test debe usar redis:// o rediss://.");
  }

  const host = url.hostname.trim().toLowerCase();
  const expectedHost = input.expectedHost?.trim().toLowerCase();
  const applicationHost = input.applicationHost?.trim().toLowerCase();
  if (!expectedHost || host !== expectedHost) {
    throw new Error("El host Redis no coincide con TEST_REDIS_HOST.");
  }
  if (!applicationHost) {
    throw new Error("REDIS_URL no está disponible para demostrar el aislamiento de Redis.");
  }
  if (host === applicationHost && !input.allowSharedInstance) {
    throw new Error("Redis de integración no puede compartir el host de REDIS_URL.");
  }
  if (host === applicationHost && input.allowSharedInstance && !input.testNamespace?.trim()) {
    throw new Error("Redis compartido requiere TEST_REDIS_NAMESPACE explícito.");
  }
  if (!host.endsWith(".upstash.io")) {
    throw new Error("Redis de integración solo acepta el endpoint Upstash de test aprobado.");
  }
  return host;
}
