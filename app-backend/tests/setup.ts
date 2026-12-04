// test/setup.ts
import "dotenv/config";

const testDatabaseUrl = process.env.TEST_DATABASE_URL_PSG;
const applicationDatabaseUrl = process.env.DATABASE_URL_psg;

if (!testDatabaseUrl) {
  throw new Error("TEST_DATABASE_URL_PSG no está configurada en .env");
}

// Sobreescribir DATABASE_URL_psg para que Prisma use la BD de test durante Vitest
if (applicationDatabaseUrl) {
  const applicationUrl = new URL(applicationDatabaseUrl);
  process.env.APP_DATABASE_HOST_FOR_TEST_GUARD = applicationUrl.hostname.toLowerCase();
  process.env.APP_DATABASE_NAME_FOR_TEST_GUARD = decodeURIComponent(applicationUrl.pathname.replace(/^\//, "")).toLowerCase();
}
if (process.env.REDIS_URL) {
  process.env.APP_REDIS_HOST_FOR_TEST_GUARD = new URL(process.env.REDIS_URL).hostname.toLowerCase();
}
if (process.env.TEST_REDIS_DISABLED === undefined) process.env.TEST_REDIS_DISABLED = "true";
process.env.DATABASE_URL_psg = testDatabaseUrl;
