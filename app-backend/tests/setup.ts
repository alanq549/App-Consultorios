// test/setup.ts
import "dotenv/config";

const testDatabaseUrl = process.env.TEST_DATABASE_URL_PSG;
const applicationDatabaseUrl = process.env.DATABASE_URL_psg;

if (!testDatabaseUrl) {
  throw new Error("TEST_DATABASE_URL_PSG no está configurada en .env");
}

// Sobreescribir DATABASE_URL_psg para que Prisma use la BD de test durante Vitest
if (applicationDatabaseUrl) {
  process.env.APP_DATABASE_HOST_FOR_TEST_GUARD = new URL(applicationDatabaseUrl).hostname.toLowerCase();
}
process.env.DATABASE_URL_psg = testDatabaseUrl;
