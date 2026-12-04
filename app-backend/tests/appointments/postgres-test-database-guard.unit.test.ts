import { describe, expect, it } from "vitest";
import { assertIsolatedPostgresTestTarget } from "../support/postgres-test-database-guard";

const url = "postgresql://user:secret@ep-test-branch.neon.tech/appointments_test?sslmode=require";
const expectedHost = "ep-test-branch.neon.tech";
const applicationHost = "ep-production-branch.neon.tech";
const applicationDatabaseName = "appointments";

describe("PostgreSQL integration target guard", () => {
  it("accepts only a pinned test host distinct from the application and a test-named database", () => {
    expect(assertIsolatedPostgresTestTarget({ url, expectedHost, applicationHost, applicationDatabaseName })).toEqual({
      host: expectedHost,
      databaseName: "appointments_test",
    });
  });

  it("rejects the application host even when it is pinned", () => {
    expect(() => assertIsolatedPostgresTestTarget({
      url: url.replace(expectedHost, applicationHost),
      expectedHost: applicationHost,
      applicationHost,
      applicationDatabaseName,
    })).toThrow(/host de aplicación/);
  });

  it("rejects generic database names and missing isolation metadata", () => {
    expect(() => assertIsolatedPostgresTestTarget({
      url: url.replace("appointments_test", "neondb"),
      expectedHost,
      applicationHost,
      applicationDatabaseName,
    })).toThrow(/nombre.*pruebas/i);
    expect(() => assertIsolatedPostgresTestTarget({ url, expectedHost, applicationHost, applicationDatabaseName: "" })).toThrow(/APP_DATABASE_NAME_FOR_TEST_GUARD/);
    expect(() => assertIsolatedPostgresTestTarget({ url, expectedHost, applicationHost, applicationDatabaseName: "appointments_test" })).toThrow(/nombre de base de aplicación/);
    expect(() => assertIsolatedPostgresTestTarget({ url, expectedHost })).toThrow(/APP_DATABASE_HOST_FOR_TEST_GUARD/);
    expect(() => assertIsolatedPostgresTestTarget({ url, applicationHost, applicationDatabaseName })).toThrow(/TEST_DATABASE_HOST/);
  });
});
