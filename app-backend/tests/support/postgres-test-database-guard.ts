export interface IsolatedPostgresTarget {
  host: string;
  databaseName: string;
}

/** Fail closed before any test writes unless URL, host pin, app isolation, and DB name all agree. */
export function assertIsolatedPostgresTestTarget(input: {
  url: string;
  expectedHost?: string;
  applicationHost?: string;
  applicationDatabaseName?: string;
}): IsolatedPostgresTarget {
  const url = new URL(input.url);
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    throw new Error("La URL de PostgreSQL de test debe usar postgres:// o postgresql://.");
  }

  const host = url.hostname.trim().toLowerCase();
  const expectedHost = input.expectedHost?.trim().toLowerCase();
  const applicationHost = input.applicationHost?.trim().toLowerCase();
  const databaseName = decodeURIComponent(url.pathname.replace(/^\//, ""));
  const applicationDatabaseName = (input.applicationDatabaseName ?? process.env.APP_DATABASE_NAME_FOR_TEST_GUARD)?.trim().toLowerCase();

  if (!expectedHost || host !== expectedHost) {
    throw new Error("El host PostgreSQL no coincide con TEST_DATABASE_HOST.");
  }
  if (!applicationHost) {
    throw new Error("APP_DATABASE_HOST_FOR_TEST_GUARD no está disponible; no se puede probar el aislamiento.");
  }
  if (!applicationDatabaseName) {
    throw new Error("APP_DATABASE_NAME_FOR_TEST_GUARD no está disponible; no se puede probar el aislamiento.");
  }
  if (host === applicationHost) {
    throw new Error("La base PostgreSQL de integración no puede usar el host de aplicación.");
  }
  if (databaseName.toLowerCase() === applicationDatabaseName) {
    throw new Error("La base PostgreSQL de integración no puede usar el nombre de base de aplicación.");
  }
  if (!host.endsWith(".neon.tech")) {
    throw new Error("La integración solo acepta el host Neon aprobado para pruebas.");
  }
  if (!/(^|[-_])(test|testing|tests|ci)([-_]|$)/i.test(databaseName)) {
    throw new Error("El nombre de TEST_DATABASE_URL_PSG debe identificar explícitamente una base de pruebas.");
  }

  return { host, databaseName };
}
