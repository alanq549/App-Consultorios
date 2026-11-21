import { describe, expect, it } from "vitest";
import { AppointmentReadPageQuerySchema } from "@/modules/appointments/appointments.dto";
import {
  decodeAppointmentReadCursor,
  encodeAppointmentReadCursor,
  InvalidAppointmentReadCursorError,
} from "@/modules/appointments/application/use-cases/reads/appointment-read-cursor";

describe("appointment read cursor", () => {
  it.each([1, 25, 100])("accepts the documented page size %i", (limit) => {
    expect(AppointmentReadPageQuerySchema.parse({ limit }).limit).toBe(limit);
  });

  it("defaults page size to 25 and rejects a page size above 100", () => {
    expect(AppointmentReadPageQuerySchema.parse({}).limit).toBe(25);
    expect(() => AppointmentReadPageQuerySchema.parse({ limit: 101 })).toThrow();
  });

  it("round-trips the complete stable key and direction", () => {
    const cursor = {
      version: 1 as const,
      direction: "HISTORY" as const,
      startsAt: new Date("2031-06-01T18:30:00.123Z"),
      id: 42,
    };
    expect(decodeAppointmentReadCursor(encodeAppointmentReadCursor(cursor), "HISTORY")).toEqual(cursor);
  });

  it.each(["!", "e30=", "", "a".repeat(513)])("rejects malformed cursor %s", (cursor) => {
    expect(() => decodeAppointmentReadCursor(cursor, "UPCOMING")).toThrow(InvalidAppointmentReadCursorError);
  });

  it("rejects a changed ID while retaining the original direction and signature", () => {
    const valid = encodeAppointmentReadCursor({
      version: 1,
      direction: "UPCOMING",
      startsAt: new Date("2031-06-01T18:30:00.000Z"),
      id: 42,
    });
    const [payloadToken, signature] = valid.split(".");
    const changedPayload = Buffer.from(payloadToken, "base64url").toString("utf8").replace('"id":42', '"id":43');
    const changed = `${Buffer.from(changedPayload).toString("base64url")}.${signature}`;
    expect(() => decodeAppointmentReadCursor(changed, "UPCOMING")).toThrow(InvalidAppointmentReadCursorError);
  });

  it("verifies a cursor with its historical key after the active version rotates", () => {
    const previousKeyring = process.env.IDEMPOTENCY_HMAC_KEYS;
    const previousActiveVersion = process.env.IDEMPOTENCY_HMAC_ACTIVE_VERSION;
    const previousLegacySecret = process.env.IDEMPOTENCY_HMAC_SECRET;
    try {
      delete process.env.IDEMPOTENCY_HMAC_SECRET;
      process.env.IDEMPOTENCY_HMAC_KEYS = JSON.stringify({ 1: "a".repeat(64), 2: "b".repeat(64) });
      process.env.IDEMPOTENCY_HMAC_ACTIVE_VERSION = "2";
      const token = encodeAppointmentReadCursor({
        version: 1,
        direction: "HISTORY",
        startsAt: new Date("2031-06-01T18:30:00.000Z"),
        id: 42,
      });
      process.env.IDEMPOTENCY_HMAC_ACTIVE_VERSION = "1";
      expect(decodeAppointmentReadCursor(token, "HISTORY").id).toBe(42);
    } finally {
      if (previousKeyring === undefined) delete process.env.IDEMPOTENCY_HMAC_KEYS;
      else process.env.IDEMPOTENCY_HMAC_KEYS = previousKeyring;
      if (previousActiveVersion === undefined) delete process.env.IDEMPOTENCY_HMAC_ACTIVE_VERSION;
      else process.env.IDEMPOTENCY_HMAC_ACTIVE_VERSION = previousActiveVersion;
      if (previousLegacySecret === undefined) delete process.env.IDEMPOTENCY_HMAC_SECRET;
      else process.env.IDEMPOTENCY_HMAC_SECRET = previousLegacySecret;
    }
  });
});
