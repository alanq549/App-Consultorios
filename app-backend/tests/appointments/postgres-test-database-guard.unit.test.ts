import { describe, expect, it } from "vitest";
import { assertIsolatedPostgresTestTarget } from "../support/postgres-test-database-guard";

const url = "postgresql://user:secret@ep-test-branch.neon.tech/appointments_test?sslmode=require";
const expectedHost = "ep-test-branch.neon.tech";
const applicationHost = "ep-production-branch.neon.tech";

describe("PostgreSQL integration target guard", () => {
  it("accepts only a pinned test host distinct from the application and a test-named database", () => {
    expect(assertIsolatedPostgresTestTarget({ url, expectedHost, applicationHost })).toEqual({
      host: expectedHost,
      databaseName: "appointments_test",
    });
  });

  it("rejects the application host even when it is pinned", () => {
    expect(() => assertIsolatedPostgresTestTarget({
      url: url.replace(expectedHost, applicationHost),
      expectedHost: applicationHost,
      applicationHost,
    })).toThrow(/host de aplicación/);
  });

  it("rejects generic database names and missing isolation metadata", () => {
    expect(() => assertIsolatedPostgresTestTarget({
      url: url.replace("appointments_test", "neondb"),
      expectedHost,
      applicationHost,
    })).toThrow(/nombre.*pruebas/i);
    expect(() => assertIsolatedPostgresTestTarget({ url, expectedHost })).toThrow(/APP_DATABASE_HOST_FOR_TEST_GUARD/);
    expect(() => assertIsolatedPostgresTestTarget({ url, applicationHost })).toThrow(/TEST_DATABASE_HOST/);
  });
});
