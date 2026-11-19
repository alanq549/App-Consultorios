import { describe, expect, it } from "vitest";
import {
  computePayloadHash,
  serializeCanonicalPayload,
  getHmacSecretForVersion,
  getActiveHmacSecretVersion,
  validateHmacConfiguration,
  CanonicalGuestBookingPayload,
} from "@/modules/appointments/application/use-cases/idempotency/payload-hasher";

describe("Hash Canónico del Payload de Reserva Guest (D0-2)", () => {
  const basePayload: CanonicalGuestBookingPayload = {
    tenantId: 1,
    operation: "create-guest",
    professionalProfileId: 42,
    serviceId: 10,
    date: "2026-12-01",
    startMin: 600,
    notes: "Primera consulta",
    guestName: "Juan Pérez",
    guestEmail: "juan@test.com",
    guestPhone: "555-1234",
  };

  it("genera una serialización determinística independientemente del orden de los campos", () => {
    const payloadA: CanonicalGuestBookingPayload = { ...basePayload };
    // Mismos datos en distinto orden de definición
    const payloadB: CanonicalGuestBookingPayload = {
      guestPhone: "555-1234",
      notes: "Primera consulta",
      guestName: "Juan Pérez",
      startMin: 600,
      date: "2026-12-01",
      serviceId: 10,
      professionalProfileId: 42,
      operation: "create-guest",
      tenantId: 1,
      guestEmail: "juan@test.com",
    };

    const serializedA = serializeCanonicalPayload(payloadA);
    const serializedB = serializeCanonicalPayload(payloadB);

    expect(serializedA).toBe(serializedB);

    const hashA = computePayloadHash(payloadA);
    const hashB = computePayloadHash(payloadB);

    expect(hashA.payloadHash).toBe(hashB.payloadHash);
    expect(hashA.version).toBe(1);
  });

  it("normaliza campos opcionales ausentes o undefined a null", () => {
    const payloadWithNulls: CanonicalGuestBookingPayload = {
      ...basePayload,
      notes: null,
      guestEmail: null,
      guestPhone: null,
    };

    const payloadWithUndefined = {
      ...basePayload,
      notes: undefined,
      guestEmail: undefined,
      guestPhone: undefined,
    } as any;

    expect(serializeCanonicalPayload(payloadWithNulls)).toBe(
      serializeCanonicalPayload(payloadWithUndefined),
    );
    expect(computePayloadHash(payloadWithNulls).payloadHash).toBe(
      computePayloadHash(payloadWithUndefined).payloadHash,
    );
  });

  it("genera un hash distinto si cambia cualquier campo funcional de la cita", () => {
    const originalHash = computePayloadHash(basePayload).payloadHash;

    const diffTenant = computePayloadHash({ ...basePayload, tenantId: 2 }).payloadHash;
    const diffService = computePayloadHash({ ...basePayload, serviceId: 11 }).payloadHash;
    const diffPro = computePayloadHash({ ...basePayload, professionalProfileId: 99 }).payloadHash;
    const diffDate = computePayloadHash({ ...basePayload, date: "2026-12-02" }).payloadHash;
    const diffStartMin = computePayloadHash({ ...basePayload, startMin: 630 }).payloadHash;
    const diffGuestName = computePayloadHash({ ...basePayload, guestName: "Carlos Gómez" }).payloadHash;

    expect(diffTenant).not.toBe(originalHash);
    expect(diffService).not.toBe(originalHash);
    expect(diffPro).not.toBe(originalHash);
    expect(diffDate).not.toBe(originalHash);
    expect(diffStartMin).not.toBe(originalHash);
    expect(diffGuestName).not.toBe(originalHash);
  });

  it("rechaza arrancar sin IDEMPOTENCY_HMAC_SECRET si no está en entorno de test", () => {
    const originalEnv = process.env.NODE_ENV;
    const originalSecret = process.env.IDEMPOTENCY_HMAC_SECRET;
    try {
      (process.env as any).NODE_ENV = "production";
      delete process.env.IDEMPOTENCY_HMAC_SECRET;
      expect(() => getHmacSecretForVersion(1)).toThrow(/Configuración insegura rechazada/);
    } finally {
      process.env.NODE_ENV = originalEnv;
      if (originalSecret) process.env.IDEMPOTENCY_HMAC_SECRET = originalSecret;
    }
  });

  it("reproduce replay con claves históricas y usa la versión activa para nuevas reservas", () => {
    const old = {
      keys: process.env.IDEMPOTENCY_HMAC_KEYS,
      active: process.env.IDEMPOTENCY_HMAC_ACTIVE_VERSION,
      secret: process.env.IDEMPOTENCY_HMAC_SECRET,
    };
    try {
      process.env.IDEMPOTENCY_HMAC_KEYS = JSON.stringify({
        1: "old-secret-0123456789-0123456789",
        2: "new-secret-0123456789-0123456789",
      });
      process.env.IDEMPOTENCY_HMAC_ACTIVE_VERSION = "2";
      delete process.env.IDEMPOTENCY_HMAC_SECRET;
      const savedHash = computePayloadHash(basePayload, 1).payloadHash;
      expect(getActiveHmacSecretVersion()).toBe(2);
      expect(computePayloadHash(basePayload).version).toBe(2);
      expect(computePayloadHash(basePayload, 1).payloadHash).toBe(savedHash);
      expect(computePayloadHash(basePayload, 2).payloadHash).not.toBe(savedHash);
    } finally {
      if (old.keys === undefined) delete process.env.IDEMPOTENCY_HMAC_KEYS; else process.env.IDEMPOTENCY_HMAC_KEYS = old.keys;
      if (old.active === undefined) delete process.env.IDEMPOTENCY_HMAC_ACTIVE_VERSION; else process.env.IDEMPOTENCY_HMAC_ACTIVE_VERSION = old.active;
      if (old.secret === undefined) delete process.env.IDEMPOTENCY_HMAC_SECRET; else process.env.IDEMPOTENCY_HMAC_SECRET = old.secret;
    }
  });

  it("rechaza secretos legacy y versionados vacíos o menores a 32 caracteres", () => {
    const oldKeys = process.env.IDEMPOTENCY_HMAC_KEYS;
    const oldSecret = process.env.IDEMPOTENCY_HMAC_SECRET;
    try {
      delete process.env.IDEMPOTENCY_HMAC_KEYS;
      process.env.IDEMPOTENCY_HMAC_SECRET = "   ";
      expect(() => getHmacSecretForVersion(1)).toThrow(/al menos 32 caracteres/);
      process.env.IDEMPOTENCY_HMAC_SECRET = "too-short";
      expect(() => getHmacSecretForVersion(1)).toThrow(/al menos 32 caracteres/);
      delete process.env.IDEMPOTENCY_HMAC_SECRET;
      process.env.IDEMPOTENCY_HMAC_KEYS = JSON.stringify({ 1: "                                " });
      expect(() => validateHmacConfiguration()).toThrow(/al menos 32 caracteres/);
    } finally {
      if (oldKeys === undefined) delete process.env.IDEMPOTENCY_HMAC_KEYS; else process.env.IDEMPOTENCY_HMAC_KEYS = oldKeys;
      if (oldSecret === undefined) delete process.env.IDEMPOTENCY_HMAC_SECRET; else process.env.IDEMPOTENCY_HMAC_SECRET = oldSecret;
    }
  });

  it("rechaza al arrancar una versión activa que no existe en el keyring", () => {
    const oldKeys = process.env.IDEMPOTENCY_HMAC_KEYS;
    const oldActive = process.env.IDEMPOTENCY_HMAC_ACTIVE_VERSION;
    const oldSecret = process.env.IDEMPOTENCY_HMAC_SECRET;
    try {
      process.env.IDEMPOTENCY_HMAC_KEYS = JSON.stringify({ 1: "valid-secret-0123456789-0123456789" });
      process.env.IDEMPOTENCY_HMAC_ACTIVE_VERSION = "2";
      delete process.env.IDEMPOTENCY_HMAC_SECRET;
      expect(() => validateHmacConfiguration()).toThrow(/no soportada o no configurada/);
    } finally {
      if (oldKeys === undefined) delete process.env.IDEMPOTENCY_HMAC_KEYS; else process.env.IDEMPOTENCY_HMAC_KEYS = oldKeys;
      if (oldActive === undefined) delete process.env.IDEMPOTENCY_HMAC_ACTIVE_VERSION; else process.env.IDEMPOTENCY_HMAC_ACTIVE_VERSION = oldActive;
      if (oldSecret === undefined) delete process.env.IDEMPOTENCY_HMAC_SECRET; else process.env.IDEMPOTENCY_HMAC_SECRET = oldSecret;
    }
  });
});

