import { createHash, randomBytes } from "node:crypto";
import { describe, expect, it, vi, beforeAll, afterAll } from "vitest";
import { Request, Response, NextFunction } from "express";
import { BookingHoldController } from "@/modules/payments/http/booking-hold.controller";
import { BookingHold } from "@/modules/payments/domain/booking-hold";
import type { BookingHoldRepositoryPort } from "@/modules/payments/application/ports/booking-hold-repository.port";
import { CreateBookingHoldUseCase } from "@/modules/payments/application/use-cases/create-booking-hold.use-case";
import { createBookingHoldRouter } from "@/modules/payments/http/booking-hold.routes";
import { validateGuestHoldTokenConfiguration } from "@/modules/payments/http/guest-hold-token";

const TEST_HMAC_SECRET = randomBytes(32).toString("base64url");
const TEST_HMAC_SECRET_V2 = randomBytes(32).toString("base64url");
const originalTokenKeys = process.env.BOOKING_HOLD_GUEST_TOKEN_KEYS;
const originalActiveTokenVersion = process.env.BOOKING_HOLD_GUEST_TOKEN_ACTIVE_VERSION;

function newIdempotencyKey(): string {
  return randomBytes(32).toString("base64url");
}

describe("Payments HTTP — BookingHold Controller & Routes", () => {
  beforeAll(() => {
    process.env.BOOKING_HOLD_GUEST_TOKEN_KEYS = JSON.stringify({ 1: TEST_HMAC_SECRET });
    process.env.BOOKING_HOLD_GUEST_TOKEN_ACTIVE_VERSION = "1";
  });
  afterAll(() => {
    if (originalTokenKeys === undefined) delete process.env.BOOKING_HOLD_GUEST_TOKEN_KEYS;
    else process.env.BOOKING_HOLD_GUEST_TOKEN_KEYS = originalTokenKeys;
    if (originalActiveTokenVersion === undefined) {
      delete process.env.BOOKING_HOLD_GUEST_TOKEN_ACTIVE_VERSION;
    } else {
      process.env.BOOKING_HOLD_GUEST_TOKEN_ACTIVE_VERSION = originalActiveTokenVersion;
    }
  });

  function createMockPipeline(reqPartial: Partial<Request> = {}) {
    let statusCode = 200;
    const headers: Record<string, string> = {};
    let responseBody: any = null;

    const req = {
      headers: {},
      params: {},
      query: {},
      body: {},
      ip: "127.0.0.1",
      ...reqPartial,
    } as unknown as Request;

    const res = {
      locals: { tenantId: 1 },
      setHeader: vi.fn((name: string, val: string) => {
        headers[name.toLowerCase()] = String(val);
      }),
      status: vi.fn((code: number) => {
        statusCode = code;
        return res;
      }),
      json: vi.fn((data: any) => {
        responseBody = data;
        return res;
      }),
    } as unknown as Response;

    const next: NextFunction = vi.fn();

    return {
      req,
      res,
      next,
      getStatus: () => statusCode,
      getHeaders: () => headers,
      getBody: () => responseBody,
    };
  }

  it("POST /holds crea la reserva temporal y responde 201 con los instantes del hold", async () => {
    const holdMock = BookingHold.create({
      id: "hold-http-1",
      slot: {
        professionalProfileId: 10,
        serviceId: 20,
        civilDate: "2026-12-01",
        appointmentDate: new Date("2026-12-01T00:00:00.000Z"),
        startMin: 600,
        endMin: 660,
        timeZone: "America/Mexico_City",
        startsAt: new Date("2026-12-01T16:00:00.000Z"),
        endsAt: new Date("2026-12-01T17:00:00.000Z"),
      },
      commercialSnapshot: {
        serviceName: "Consulta General",
        serviceDescription: "Consulta",
        price: "750.00",
        currency: "MXN",
        durationMin: 60,
        snapshotStatus: "VERIFIED",
      },
      payeeScope: "TENANT",
      payeeId: 1,
      tenantId: 1,
      collectionPolicy: {
        policyType: "TENANT_COLLECTS",
        precedence: "TENANT",
        policyVersion: 1,
        collectionAccountId: "coll-acc-tenant-01",
        effectiveFrom: new Date("2026-01-01T00:00:00.000Z"),
      },
    });

    const createUseCaseMock = {
      execute: vi.fn().mockImplementation(async (input) =>
        BookingHold.create({
          id: "hold-http-1",
          slot: holdMock.slot,
          commercialSnapshot: holdMock.commercialSnapshot,
          payeeScope: "TENANT",
          payeeId: 1,
          tenantId: 1,
          collectionPolicy: holdMock.collectionPolicy,
          guestAccessTokenHash: input.guestAccessTokenHash,
        }),
      ),
    } as unknown as CreateBookingHoldUseCase;

    const repoMock = {} as BookingHoldRepositoryPort;

    const controller = new BookingHoldController(createUseCaseMock, repoMock);
    const idempotencyKey = newIdempotencyKey();

    const pipeline = createMockPipeline({
      body: {
        professionalProfileId: 10,
        serviceId: 20,
        date: "2032-12-01",
        startMin: 600,
        idempotencyKey,
        guestName: "Invitado Prueba",
        guestEmail: "invitado@test.com",
      },
    });

    await controller.create(pipeline.req, pipeline.res, pipeline.next);

    expect(pipeline.getStatus()).toBe(201);
    expect(pipeline.getBody().success).toBe(true);
    expect(pipeline.getBody().data.id).toBe("hold-http-1");
    const initialHoldToken = pipeline.getBody().data.holdToken;
    expect(initialHoldToken).toBeDefined();
    expect(initialHoldToken).not.toBe("hold-http-1");
    expect(pipeline.getBody().data.status).toBe("HELD");
    expect(pipeline.getBody().data.heldExpiresAt).toBeDefined();
    expect(pipeline.getBody().data.expiryPendingUntil).toBeDefined();

    // Replay idempotente legítimo: si la respuesta inicial se perdió en tránsito,
    // el cliente reintenta con la misma idempotencyKey y datos guest idénticos;
    // el controller recupera de forma segura el mismo holdToken.
    const expectedHash = createHash("sha256").update(initialHoldToken, "utf8").digest("hex");
    const replayUseCaseMock = {
      execute: vi.fn().mockResolvedValue(
        BookingHold.create({
          id: "hold-http-1",
          slot: holdMock.slot,
          commercialSnapshot: holdMock.commercialSnapshot,
          payeeScope: "TENANT",
          payeeId: 1,
          tenantId: 1,
          collectionPolicy: holdMock.collectionPolicy,
          guestAccessTokenHash: expectedHash,
        }),
      ),
    } as unknown as CreateBookingHoldUseCase;
    const replayController = new BookingHoldController(replayUseCaseMock, repoMock);
    const replayPipeline = createMockPipeline({
      body: {
        professionalProfileId: 10,
        serviceId: 20,
        date: "2032-12-01",
        startMin: 600,
        idempotencyKey,
        guestName: "Invitado Prueba",
      },
    });
    await replayController.create(replayPipeline.req, replayPipeline.res, replayPipeline.next);
    expect(replayPipeline.getStatus()).toBe(201);
    expect(replayPipeline.getBody().data.holdToken).toBe(initialHoldToken);

    // Solicitud guest sin guestName debe rechazarse con 400
    const missingGuestPipeline = createMockPipeline({
      body: {
        professionalProfileId: 10,
        serviceId: 20,
        date: "2032-12-01",
        startMin: 600,
        idempotencyKey: newIdempotencyKey(),
      },
    });
    await controller.create(
      missingGuestPipeline.req,
      missingGuestPipeline.res,
      missingGuestPipeline.next,
    );
    expect(missingGuestPipeline.getStatus()).toBe(400);
  });

  it("GET /holds/:id responde 404 si el hold no existe", async () => {
    const repoMock = {
      findHoldById: vi.fn().mockResolvedValue(null),
    } as unknown as BookingHoldRepositoryPort;

    const controller = new BookingHoldController(
      {} as CreateBookingHoldUseCase,
      repoMock,
    );

    const pipeline = createMockPipeline({
      params: { id: "non-existent-uuid" },
    });

    await controller.getById(pipeline.req, pipeline.res, pipeline.next);

    expect(pipeline.getStatus()).toBe(404);
    expect(pipeline.getBody().success).toBe(false);
    expect(pipeline.getBody().message).toBe("BookingHold no encontrado");
  });

  it("GET /holds/:id responde 200 con la información del hold", async () => {
    const rawToken = "secret-guest-token-123";
    const tokenHash = createHash("sha256").update(rawToken, "utf8").digest("hex");

    const holdMock = BookingHold.create({
      id: "hold-existing-uuid",
      slot: {
        professionalProfileId: 10,
        serviceId: 20,
        civilDate: "2026-12-01",
        appointmentDate: new Date("2026-12-01T00:00:00.000Z"),
        startMin: 600,
        endMin: 660,
        timeZone: "America/Mexico_City",
        startsAt: new Date("2026-12-01T16:00:00.000Z"),
        endsAt: new Date("2026-12-01T17:00:00.000Z"),
      },
      commercialSnapshot: {
        serviceName: "Consulta General",
        serviceDescription: "Consulta",
        price: "750.00",
        currency: "MXN",
        durationMin: 60,
        snapshotStatus: "VERIFIED",
      },
      payeeScope: "TENANT",
      payeeId: 1,
      tenantId: 1,
      guestAccessTokenHash: tokenHash,
      collectionPolicy: {
        policyType: "TENANT_COLLECTS",
        precedence: "TENANT",
        policyVersion: 1,
        collectionAccountId: "coll-acc-tenant-01",
        effectiveFrom: new Date("2026-01-01T00:00:00.000Z"),
      },
    });

    const repoMock = {
      findHoldById: vi.fn().mockResolvedValue(holdMock),
    } as unknown as BookingHoldRepositoryPort;
    const paymentCheckoutRepository = {
      findLatestForBookingHold: vi.fn().mockResolvedValue({
        intentId: "intent-1", eligibilityStatus: "OPEN", attemptId: "attempt-1",
        attemptStatus: "REJECTED", preferenceId: null, checkoutUrl: null,
      }),
    } as unknown as import("@/modules/payments/application/ports/payment-checkout-repository.port").PaymentCheckoutRepositoryPort;

    const controller = new BookingHoldController(
      {} as CreateBookingHoldUseCase,
      repoMock,
      undefined,
      paymentCheckoutRepository,
    );

    // Usar el id como token NO debe funcionar
    const badTokenPipeline = createMockPipeline({
      params: { id: "hold-existing-uuid" },
      headers: { "x-hold-token": "hold-existing-uuid" },
    });
    await controller.getById(badTokenPipeline.req, badTokenPipeline.res, badTokenPipeline.next);
    expect(badTokenPipeline.getStatus()).toBe(401);

    // El token independiente válido sí debe funcionar
    const pipeline = createMockPipeline({
      params: { id: "hold-existing-uuid" },
      headers: { "x-hold-token": rawToken },
    });

    await controller.getById(pipeline.req, pipeline.res, pipeline.next);

    expect(pipeline.getStatus()).toBe(200);
    expect(pipeline.getBody().success).toBe(true);
    expect(pipeline.getBody().data.id).toBe("hold-existing-uuid");
    expect(pipeline.getBody().data.status).toBe("HELD");
    expect(pipeline.getBody().data.payment).toEqual({ attemptStatus: "REJECTED", eligibilityStatus: "OPEN" });
  });

  it("GET /holds/:id rechaza con 401 a un usuario autenticado si intenta leer un hold guest sin X-Hold-Token", async () => {
    const holdMock = BookingHold.create({
      id: "hold-guest-uuid",
      slot: {
        professionalProfileId: 10,
        serviceId: 20,
        civilDate: "2026-12-01",
        appointmentDate: new Date("2026-12-01T00:00:00.000Z"),
        startMin: 600,
        endMin: 660,
        timeZone: "America/Mexico_City",
        startsAt: new Date("2026-12-01T16:00:00.000Z"),
        endsAt: new Date("2026-12-01T17:00:00.000Z"),
      },
      commercialSnapshot: {
        serviceName: "Consulta General",
        serviceDescription: "Consulta",
        price: "750.00",
        currency: "MXN",
        durationMin: 60,
        snapshotStatus: "VERIFIED",
      },
      payeeScope: "TENANT",
      payeeId: 1,
      tenantId: 1,
      clientUserId: null,
      collectionPolicy: {
        policyType: "TENANT_COLLECTS",
        precedence: "TENANT",
        policyVersion: 1,
        collectionAccountId: "coll-acc-tenant-01",
        effectiveFrom: new Date("2026-01-01T00:00:00.000Z"),
      },
    });

    const repoMock = {
      findHoldById: vi.fn().mockResolvedValue(holdMock),
    } as unknown as BookingHoldRepositoryPort;

    const controller = new BookingHoldController(
      {} as CreateBookingHoldUseCase,
      repoMock,
    );

    const pipeline = createMockPipeline({
      params: { id: "hold-guest-uuid" },
      user: { id: 99, role: "CLIENT" },
    } as unknown as Partial<Request>);

    await controller.getById(pipeline.req, pipeline.res, pipeline.next);
    expect(pipeline.getStatus()).toBe(401);
  });

  it("GET /holds/:id rechaza con 403 acceso cross-tenant y acceso de otro usuario autenticado", async () => {
    const holdMock = BookingHold.create({
      id: "hold-user-uuid",
      slot: {
        professionalProfileId: 10,
        serviceId: 20,
        civilDate: "2026-12-01",
        appointmentDate: new Date("2026-12-01T00:00:00.000Z"),
        startMin: 600,
        endMin: 660,
        timeZone: "America/Mexico_City",
        startsAt: new Date("2026-12-01T16:00:00.000Z"),
        endsAt: new Date("2026-12-01T17:00:00.000Z"),
      },
      commercialSnapshot: {
        serviceName: "Consulta General",
        serviceDescription: "Consulta",
        price: "750.00",
        currency: "MXN",
        durationMin: 60,
        snapshotStatus: "VERIFIED",
      },
      payeeScope: "TENANT",
      payeeId: 1,
      tenantId: 2,
      clientUserId: 55,
      collectionPolicy: {
        policyType: "TENANT_COLLECTS",
        precedence: "TENANT",
        policyVersion: 1,
        collectionAccountId: "coll-acc-tenant-01",
        effectiveFrom: new Date("2026-01-01T00:00:00.000Z"),
      },
    });

    const repoMock = {
      findHoldById: vi.fn().mockResolvedValue(holdMock),
    } as unknown as BookingHoldRepositoryPort;

    const controller = new BookingHoldController(
      {} as CreateBookingHoldUseCase,
      repoMock,
    );

    // Cross-tenant (res.locals.tenantId === 1, hold.tenantId === 2)
    const crossTenant = createMockPipeline({
      params: { id: "hold-user-uuid" },
      user: { id: 55, role: "CLIENT" },
    } as unknown as Partial<Request>);
    await controller.getById(crossTenant.req, crossTenant.res, crossTenant.next);
    expect(crossTenant.getStatus()).toBe(403);

    // Mismo tenant (2), otro usuario (77 !== 55)
    const otherUser = createMockPipeline({
      params: { id: "hold-user-uuid" },
      user: { id: 77, role: "CLIENT" },
    } as unknown as Partial<Request>);
    otherUser.res.locals.tenantId = 2;
    await controller.getById(otherUser.req, otherUser.res, otherUser.next);
    expect(otherUser.getStatus()).toBe(403);
  });

  it("POST /holds replay guest con la misma clave y payload idéntico recupera exitosamente el hold y su holdToken", async () => {
    const holds = new Map<string, BookingHold>();
    const repoMock = {
      saveHold: vi.fn(async (h: BookingHold) => {
        holds.set(h.id, h);
      }),
      findHoldById: vi.fn(async (id: string) => holds.get(id) ?? null),
      findHoldByIdempotencyKey: vi.fn(async ({ idempotencyKey }: any) => {
        for (const h of holds.values()) {
          if (h.idempotencyKey === idempotencyKey) return h;
        }
        return null;
      }),
      findActiveHoldForSlot: vi.fn(async () => null),
      updateHoldStatusWithCas: vi.fn(async () => true),
    } as unknown as BookingHoldRepositoryPort;

    const lockMock = {
      lockSlotForHold: vi.fn().mockResolvedValue(undefined),
    };
    const catalogMock = {
      getBookableService: vi.fn().mockResolvedValue({
        id: 20,
        professionalProfileId: 10,
        affiliationId: 1,
        name: "Consulta General",
        description: "Consulta",
        durationMin: 60,
        price: "750.00",
        currency: "MXN",
        specialtyId: 5,
      }),
    };
    const timeZoneMock = {
      getTimeZone: vi.fn().mockResolvedValue("America/Mexico_City"),
    };
    const validatorMock = {
      validateSlot: vi.fn().mockResolvedValue(undefined),
    };
    const payeeConfigMock = {
      resolvePayeeConnection: vi.fn().mockResolvedValue({
        id: "conn-1",
        payeeScope: "TENANT",
        payeeId: 1,
        provider: "MERCADO_PAGO",
        merchantId: "mp-1",
        secretVaultRef: "sec-1",
        status: "ACTIVE",
      }),
      resolveCollectionPolicy: vi.fn().mockResolvedValue({
        payeeScope: "TENANT",
        payeeId: 1,
        collectionPolicy: {
          policyType: "TENANT_COLLECTS",
          precedence: "TENANT",
          policyVersion: 1,
          collectionAccountId: "coll-1",
          effectiveFrom: new Date("2026-01-01"),
        },
      }),
    };
    const dummyUow = {
      runInTransaction: async <T>(fn: (tx: any) => Promise<T>): Promise<T> => fn({}),
    };

    const useCase = new CreateBookingHoldUseCase(
      lockMock,
      catalogMock,
      timeZoneMock,
      validatorMock,
      repoMock,
      dummyUow as any,
      payeeConfigMock as any,
    );
    const controller = new BookingHoldController(useCase, repoMock);

    const guestPayload = {
      professionalProfileId: 10,
      serviceId: 20,
      date: "2032-12-01",
      startMin: 600,
      idempotencyKey: newIdempotencyKey(),
      guestName: "Paciente Replay",
      guestEmail: "replay@test.invalid",
    };

    // Primer intento HTTP
    const pipeline1 = createMockPipeline({ body: guestPayload });
    await controller.create(pipeline1.req, pipeline1.res, pipeline1.next);
    expect(pipeline1.getStatus()).toBe(201);
    const firstBody = pipeline1.getBody();
    expect(firstBody.success).toBe(true);
    const holdId = firstBody.data.id;
    const holdToken = firstBody.data.holdToken;
    expect(holdToken).toBeDefined();

    // La versión anterior se conserva en el keyring para recuperar reintentos tras rotar.
    process.env.BOOKING_HOLD_GUEST_TOKEN_KEYS = JSON.stringify({
      1: TEST_HMAC_SECRET,
      2: TEST_HMAC_SECRET_V2,
    });
    process.env.BOOKING_HOLD_GUEST_TOKEN_ACTIVE_VERSION = "2";
    try {
      const pipeline2 = createMockPipeline({ body: guestPayload });
      await controller.create(pipeline2.req, pipeline2.res, pipeline2.next);
      expect(pipeline2.getStatus()).toBe(201);
      const secondBody = pipeline2.getBody();
      expect(secondBody.success).toBe(true);
      expect(secondBody.data.id).toBe(holdId);
      expect(secondBody.data.holdToken).toBe(holdToken);
    } finally {
      process.env.BOOKING_HOLD_GUEST_TOKEN_KEYS = JSON.stringify({ 1: TEST_HMAC_SECRET });
      process.env.BOOKING_HOLD_GUEST_TOKEN_ACTIVE_VERSION = "1";
    }

    // Consulta con GET /holds/:id usando el token recuperado: autorizado con 200
    const getPipeline = createMockPipeline({
      params: { id: holdId },
      headers: { "x-hold-token": holdToken },
    });
    await controller.getById(getPipeline.req, getPipeline.res, getPipeline.next);
    expect(getPipeline.getStatus()).toBe(200);
    expect(getPipeline.getBody().data.id).toBe(holdId);
  });

  it("createBookingHoldRouter registra creación, checkout y lectura de holds", () => {
    const router = createBookingHoldRouter({
      create: vi.fn(),
      createCheckout: vi.fn(),
      getById: vi.fn(),
    } as unknown as BookingHoldController);
    expect(router).toBeDefined();
    expect(router.stack).toHaveLength(3);
  });

  it("POST /holds guest rechaza claves débiles y acepta claves CSPRNG base64url de 32 bytes", async () => {
    const repoMock = {} as BookingHoldRepositoryPort;
    const useCaseMock = { execute: vi.fn() } as unknown as CreateBookingHoldUseCase;
    const controller = new BookingHoldController(useCaseMock, repoMock);

    const shortKey = "a".repeat(31);
    const pipeline = createMockPipeline({
      body: {
        professionalProfileId: 10,
        serviceId: 20,
        date: "2032-12-01",
        startMin: 600,
        idempotencyKey: shortKey,
        guestName: "Invitado Test",
      },
    });
    await controller.create(pipeline.req, pipeline.res, pipeline.next);
    expect(pipeline.next).toHaveBeenCalledTimes(1);
    expect(useCaseMock.execute).not.toHaveBeenCalled();
    const repeatedKeyPipeline = createMockPipeline({
      body: {
        professionalProfileId: 10,
        serviceId: 20,
        date: "2032-12-01",
        startMin: 600,
        idempotencyKey: "A".repeat(43),
        guestName: "Invitado Test",
      },
    });
    await controller.create(
      repeatedKeyPipeline.req,
      repeatedKeyPipeline.res,
      repeatedKeyPipeline.next,
    );
    expect(repeatedKeyPipeline.next).toHaveBeenCalledTimes(1);
    expect(useCaseMock.execute).not.toHaveBeenCalled();

    const validKey = newIdempotencyKey();
    const pipelineOk = createMockPipeline({
      body: {
        professionalProfileId: 10,
        serviceId: 20,
        date: "2032-12-01",
        startMin: 600,
        idempotencyKey: validKey,
        guestName: "Invitado Test",
      },
    });
    await controller.create(pipelineOk.req, pipelineOk.res, pipelineOk.next);
    expect(pipelineOk.next).toHaveBeenCalledTimes(1);
  });

  it("falla al iniciar y deshabilita la creación guest si falta el keyring dedicado", async () => {
    const originalKeys = process.env.BOOKING_HOLD_GUEST_TOKEN_KEYS;
    const originalVersion = process.env.BOOKING_HOLD_GUEST_TOKEN_ACTIVE_VERSION;
    const originalNodeEnv = process.env.NODE_ENV;
    const originalLegacySecret = process.env.IDEMPOTENCY_HMAC_SECRET;
    delete process.env.BOOKING_HOLD_GUEST_TOKEN_KEYS;
    delete process.env.BOOKING_HOLD_GUEST_TOKEN_ACTIVE_VERSION;
    process.env.NODE_ENV = "production";
    process.env.IDEMPOTENCY_HMAC_SECRET = TEST_HMAC_SECRET;

    expect(() => validateGuestHoldTokenConfiguration()).toThrow(
      "BOOKING_HOLD_GUEST_TOKEN_KEYS",
    );
    process.env.BOOKING_HOLD_GUEST_TOKEN_KEYS = JSON.stringify({ 1: "A".repeat(43) });
    process.env.BOOKING_HOLD_GUEST_TOKEN_ACTIVE_VERSION = "1";
    expect(() => validateGuestHoldTokenConfiguration()).toThrow(
      "clave CSPRNG de 32 bytes",
    );
    delete process.env.BOOKING_HOLD_GUEST_TOKEN_KEYS;
    delete process.env.BOOKING_HOLD_GUEST_TOKEN_ACTIVE_VERSION;

    const repoMock = {} as BookingHoldRepositoryPort;
    const useCaseMock = { execute: vi.fn() } as unknown as CreateBookingHoldUseCase;
    const controller = new BookingHoldController(useCaseMock, repoMock);

    const pipeline = createMockPipeline({
      body: {
        professionalProfileId: 10,
        serviceId: 20,
        date: "2032-12-01",
        startMin: 600,
        idempotencyKey: newIdempotencyKey(),
        guestName: "Invitado Sin Secreto",
      },
    });
    await controller.create(pipeline.req, pipeline.res, pipeline.next);

    expect(pipeline.next).toHaveBeenCalledTimes(1);
    const err = (pipeline.next as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toContain("BOOKING_HOLD_GUEST_TOKEN_KEYS");

    if (originalKeys === undefined) delete process.env.BOOKING_HOLD_GUEST_TOKEN_KEYS;
    else process.env.BOOKING_HOLD_GUEST_TOKEN_KEYS = originalKeys;
    if (originalVersion === undefined) delete process.env.BOOKING_HOLD_GUEST_TOKEN_ACTIVE_VERSION;
    else process.env.BOOKING_HOLD_GUEST_TOKEN_ACTIVE_VERSION = originalVersion;
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
    if (originalLegacySecret === undefined) delete process.env.IDEMPOTENCY_HMAC_SECRET;
    else process.env.IDEMPOTENCY_HMAC_SECRET = originalLegacySecret;
  });
});
