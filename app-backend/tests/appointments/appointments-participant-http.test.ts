import crypto from "crypto";
import { describe, expect, it, beforeEach, vi } from "vitest";
import { Request, Response, NextFunction } from "express";
import { AppointmentsController } from "@/modules/appointments/appointments.controller";
import { errorHandler } from "@/shared/http/errorHandler";
import { CreateGuestAppointmentUseCase } from "@/modules/appointments/application/use-cases/guest/create-guest-appointment.use-case";
import { ApplyGuestLegalHoldUseCase } from "@/modules/appointments/application/use-cases/retention/apply-guest-legal-hold.use-case";
import { ReleaseGuestLegalHoldUseCase } from "@/modules/appointments/application/use-cases/retention/release-guest-legal-hold.use-case";
import { RetryGuestRetentionJobUseCase } from "@/modules/appointments/application/use-cases/retention/retry-guest-retention-job.use-case";
import { PlatformRetentionAuthorization } from "@/modules/appointments/infrastructure/auth/platform-retention-authorization";
import { RedisDistributedRateLimiter } from "@/modules/appointments/infrastructure/rate-limiter/redis-distributed-rate-limiter";
import {
  ClaimKeyInput,
  CommittedIdempotencyRecord,
  IdempotencyRepositoryPort,
} from "@/modules/appointments/application/ports/idempotency-repository.port";
import { GuestRetentionRepositoryPort } from "@/modules/appointments/application/ports/guest-retention-repository.port";
import { ClientProfileLookupPort } from "@/modules/appointments/application/ports/client-profile-lookup.port";
import { JwtAccessTokenService } from "@/modules/identity/infrastructure/jwt-access-token-service";
import { CreateAppointmentUseCase } from "@/modules/appointments/application/use-cases/create-appointment.use-case";

describe("Participante, Idempotencia y Retención Guest — Controller & HTTP Contract (D0-1, D0-2, D0-12)", () => {
  const tokenService = new JwtAccessTokenService();

  const authorizedUserId = 10;
  const unauthorizedUserId = 99;

  let authRetention: PlatformRetentionAuthorization;
  let inMemoryIdempotencyDb: Map<string, CommittedIdempotencyRecord>;
  let activeHolds: Set<string>;
  let rateLimiter: RedisDistributedRateLimiter;
  let authenticatedBookingSpy: ReturnType<typeof vi.fn<(input: any) => Promise<any>>>;

  function generateValidKey(): string {
    return crypto.randomBytes(32).toString("base64url");
  }

  interface MockHttpPipeline {
    req: Request;
    res: Response;
    next: NextFunction;
    getStatus: () => number;
    getHeaders: () => Record<string, string>;
    getBody: () => any;
  }

  function createMockPipeline(reqPartial: Partial<Request> = {}): MockHttpPipeline {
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

    const next: NextFunction = vi.fn((err?: any) => {
      if (err) {
        errorHandler(err, req, res, next);
      }
    });

    return {
      req,
      res,
      next,
      getStatus: () => statusCode,
      getHeaders: () => headers,
      getBody: () => responseBody,
    };
  }

  beforeEach(() => {
    inMemoryIdempotencyDb = new Map();
    activeHolds = new Set();
    rateLimiter = new RedisDistributedRateLimiter({ allowInMemoryFallback: true });

    const dummyTx = { __mockTx: true } as any;
    const dummyTxRunner = { run: async <T>(fn: (tx: any) => Promise<T>): Promise<T> => fn(dummyTx) };

    authRetention = new PlatformRetentionAuthorization({
      holdAllowedUserIds: [authorizedUserId],
      retryAllowedUserIds: [authorizedUserId],
    });

    const mockIdempotencyRepo: IdempotencyRepositoryPort = {
      async claimOrTakeoverKey(input: ClaimKeyInput) {
        const compositeKey = `${input.tenantId}:${input.operation}:${input.keyHash}`;
        const existing = inMemoryIdempotencyDb.get(compositeKey);

        if (existing) {
          if (existing.expiresAt.getTime() > Date.now()) {
            return { outcome: "CONFLICT" };
          }
        }

        const newRecord: CommittedIdempotencyRecord = {
          id: Math.floor(Math.random() * 1000) + 1,
          tenantId: input.tenantId,
          operation: input.operation,
          keyHash: input.keyHash,
          payloadHash: input.payloadHash,
          payloadHashKeyVersion: input.payloadHashKeyVersion,
          state: "PROCESSING",
          appointmentId: null,
          expiresAt: new Date(Date.now() + 86400000),
        };
        inMemoryIdempotencyDb.set(compositeKey, newRecord);
        return { outcome: "ACQUIRED", recordId: newRecord.id };
      },

      async findCommitted(tenantId: number, operation: string, keyHash: string) {
        return inMemoryIdempotencyDb.get(`${tenantId}:${operation}:${keyHash}`) ?? null;
      },

      async completeKey(recordId: number, appointmentId: number) {
        for (const [key, record] of inMemoryIdempotencyDb.entries()) {
          if (record.id === recordId) {
            record.state = "COMPLETED";
            record.appointmentId = appointmentId;
            inMemoryIdempotencyDb.set(key, record);
            break;
          }
        }
      },
    };

    const mockRetentionRepo: Partial<GuestRetentionRepositoryPort> = {
      async upsertEligibility() {},
      async addHoldEvent(event) {
        if (event.action === "HOLD") {
          activeHolds.add(event.holdId);
        } else {
          activeHolds.delete(event.holdId);
        }
      },
      async isHoldIdActive(holdId: string) {
        return activeHolds.has(holdId);
      },
      async isHoldActiveForGuest(holdId: string, _guestId: number) {
        return activeHolds.has(holdId);
      },
      async addJobAudit() {},
      async reactivateFailed() {},
      async reactivateFailedTransactionally() {},
      async findByGuestId(guestId: number) {
        return {
          id: 1,
          guestId,
          eligibleAt: new Date(),
          status: "FAILED",
          leaseToken: null,
          leaseUntil: null,
          attemptCount: 10,
          nextAttemptAt: null,
          lastAttemptAt: new Date(),
          lastErrorCode: "MAX_ATTEMPTS",
          anonymizedAt: null,
        } as any;
      },
    };

    const mockClientLookup: ClientProfileLookupPort = {
      async findProfileIdByUserId(userId: number) {
        if (userId === authorizedUserId) return 55;
        return null;
      },
    };

    authenticatedBookingSpy = vi.fn(async ({ data }: any) => ({
      id: 999,
      date: `${data.date}T00:00:00.000Z`,
      startMin: data.startMin,
      endMin: data.startMin + 30,
      status: "PENDING",
      snapshotStatus: "VERIFIED",
      service: { id: data.serviceId, name: "S", description: "D", durationMin: 30, price: "100.00", currency: "MXN", valueSource: "HISTORICAL_SNAPSHOT" },
      professional: { id: data.professionalProfileId, name: "P", user: { id: 1, email: "p@t.com" } },
    }));
    const createAppointmentUseCase = new CreateAppointmentUseCase(
      mockClientLookup,
      dummyTxRunner,
      { lockForBooking: async () => {} },
      { book: (input) => authenticatedBookingSpy(input) },
      { enqueueCreated: async () => {}, enqueue: async () => {} },
    );

    const createGuestUseCase = new CreateGuestAppointmentUseCase(
      rateLimiter,
      mockIdempotencyRepo,
      mockRetentionRepo as GuestRetentionRepositoryPort,
      {
        book: async (_tenantId, data, _tx) => ({
          appointment: {
            id: 801,
            date: "2026-12-10T00:00:00.000Z",
            startMin: data.startMin,
            endMin: data.startMin + 30,
            status: "PENDING",
            snapshotStatus: "VERIFIED",
            service: {
              id: data.serviceId,
              name: "Consulta",
              description: "Desc",
              durationMin: 30,
              price: "300.00",
              currency: "MXN",
              valueSource: "HISTORICAL_SNAPSHOT",
            },
            professional: {
              id: data.professionalProfileId,
              name: "Dr. Prueba",
              user: { id: 101, email: "doc@test.com" },
            },
          },
          guestId: 99,
          endsAt: new Date("2026-12-10T10:30:00.000Z"),
        }),
      },
      dummyTxRunner,
      { lockForBooking: async () => {} },
      { enqueueCreated: async () => {}, enqueue: async () => {} },
    );

    const applyHoldUseCase = new ApplyGuestLegalHoldUseCase(
      mockRetentionRepo as GuestRetentionRepositoryPort,
      authRetention,
    );
    const releaseHoldUseCase = new ReleaseGuestLegalHoldUseCase(
      mockRetentionRepo as GuestRetentionRepositoryPort,
      authRetention,
    );
    const retryRetentionUseCase = new RetryGuestRetentionJobUseCase(
      mockRetentionRepo as GuestRetentionRepositoryPort,
      authRetention,
    );

    AppointmentsController.injectDependencies({
      createAppointmentUseCase,
      createGuestAppointmentUseCase: createGuestUseCase,
      applyGuestLegalHoldUseCase: applyHoldUseCase,
      releaseGuestLegalHoldUseCase: releaseHoldUseCase,
      retryGuestRetentionJobUseCase: retryRetentionUseCase,
    });
  });

  const validGuestPayload = {
    professionalProfileId: 10,
    serviceId: 2,
    date: "2026-12-10",
    startMin: 600,
    guestName: "Carlos Invitado",
    guestEmail: "carlos@test.com",
    guestPhone: "555-4321",
  };

  describe("Cita Cliente Autenticado (D0-1)", () => {
    it("deriva clientProfileId del usuario autenticado y rechaza si no tiene perfil (404)", async () => {
      const pipeline = createMockPipeline({
        user: { id: unauthorizedUserId, role: "CLIENT" } as any,
        body: {
          professionalProfileId: 10,
          serviceId: 2,
          date: "2026-12-10",
          startMin: 600,
        },
      });

      await AppointmentsController.create(pipeline.req, pipeline.res, pipeline.next);

      expect(pipeline.getStatus()).toBe(404);
      expect(pipeline.getBody().message).toMatch(/Perfil de cliente no existe/);
    });

    it("crea la cita del cliente resolviendo el profile del actor y nunca un ID arbitrario del body", async () => {
      const pipeline = createMockPipeline({
        user: { id: authorizedUserId, role: "CLIENT" } as any,
        body: {
          professionalProfileId: 10,
          serviceId: 2,
          date: "2026-12-10",
          startMin: 600,
          // Un atacante envía un clientProfileId arbitrario
          clientProfileId: 123456,
        },
      });

      await AppointmentsController.create(pipeline.req, pipeline.res, pipeline.next);

      expect(pipeline.getStatus()).toBe(201);
      // La aplicación deriva el participante del actor y el body no puede elegir otro perfil.
      expect(authenticatedBookingSpy).toHaveBeenCalledWith(expect.objectContaining({
        clientProfileId: 55,
        tenantId: 1,
        data: expect.not.objectContaining({ clientProfileId: 123456 }),
      }));
    });
  });

  describe("POST /create-guest (D0-2)", () => {
    it("rechaza si falta el encabezado Idempotency-Key con 400", async () => {
      const pipeline = createMockPipeline({
        body: validGuestPayload,
        headers: {},
      });

      await AppointmentsController.createGuest(pipeline.req, pipeline.res, pipeline.next);

      expect(pipeline.getStatus()).toBe(400);
      expect(pipeline.getBody().message).toMatch(/Idempotency-Key es obligatorio/);
    });

    it("rechaza si Idempotency-Key tiene longitud o formato inválido con 400", async () => {
      const pipeline = createMockPipeline({
        body: validGuestPayload,
        headers: { "idempotency-key": "too_short" },
      });

      await AppointmentsController.createGuest(pipeline.req, pipeline.res, pipeline.next);

      expect(pipeline.getStatus()).toBe(400);
      expect(pipeline.getBody().message).toMatch(/Idempotency-Key inválida/);
    });

    it("crea la cita exitosamente con 201 en la primera llamada con clave válida", async () => {
      const key = generateValidKey();
      const pipeline = createMockPipeline({
        body: validGuestPayload,
        headers: { "idempotency-key": key },
      });

      await AppointmentsController.createGuest(pipeline.req, pipeline.res, pipeline.next);

      expect(pipeline.getStatus()).toBe(201);
      expect(pipeline.getBody().id).toBe(801);
      expect(pipeline.getHeaders()["idempotency-replayed"]).toBeUndefined();
    });

    it("reproduce la respuesta (Replay) con 200 y Idempotency-Replayed: true sin PII ante reintento de misma clave y payload", async () => {
      const key = generateValidKey();

      // Primera llamada
      const first = createMockPipeline({
        body: validGuestPayload,
        headers: { "idempotency-key": key },
      });
      await AppointmentsController.createGuest(first.req, first.res, first.next);
      expect(first.getStatus()).toBe(201);

      // Reintento idéntico
      const replay = createMockPipeline({
        body: validGuestPayload,
        headers: { "idempotency-key": key },
      });
      await AppointmentsController.createGuest(replay.req, replay.res, replay.next);

      expect(replay.getStatus()).toBe(200);
      expect(replay.getHeaders()["idempotency-replayed"]).toBe("true");
      expect(replay.getBody()).toEqual({
        appointmentId: 801,
        replayed: true,
      });
      expect(replay.getBody().guestName).toBeUndefined();
      expect(replay.getBody().service).toBeUndefined();
    });

    it("rechaza con 409 Conflict si se envía la misma clave pero con un payload diferente", async () => {
      const key = generateValidKey();

      // Primera llamada
      const first = createMockPipeline({
        body: validGuestPayload,
        headers: { "idempotency-key": key },
      });
      await AppointmentsController.createGuest(first.req, first.res, first.next);

      // Segunda llamada con startMin distinto
      const conflict = createMockPipeline({
        body: { ...validGuestPayload, startMin: 630 },
        headers: { "idempotency-key": key },
      });
      await AppointmentsController.createGuest(conflict.req, conflict.res, conflict.next);

      expect(conflict.getStatus()).toBe(409);
      expect(conflict.getBody().message).toMatch(/Conflicto de clave de idempotencia/);
    });

    it("rechaza con 429 Too Many Requests y cabecera Retry-After si se excede el rate limit", async () => {
      const ip = "192.168.1.100";

      // Consumir 5 solicitudes permitidas
      for (let i = 0; i < 5; i++) {
        const key = generateValidKey();
        const p = createMockPipeline({
          ip,
          body: validGuestPayload,
          headers: { "idempotency-key": key },
        });
        await AppointmentsController.createGuest(p.req, p.res, p.next);
        expect(p.getStatus()).toBe(201);
      }

      // La 6ta solicitud debe retornar 429 con Retry-After
      const key = generateValidKey();
      const p429 = createMockPipeline({
        ip,
        body: validGuestPayload,
        headers: { "idempotency-key": key },
      });
      await AppointmentsController.createGuest(p429.req, p429.res, p429.next);

      expect(p429.getStatus()).toBe(429);
      expect(p429.getHeaders()["retry-after"]).toBeDefined();
      expect(Number(p429.getHeaders()["retry-after"])).toBeGreaterThan(0);
    });
  });

  describe("Endpoints de Retención y Legal Hold (D0-12)", () => {
    it("POST /guests/:guestId/hold rechaza con 403 a usuarios no autorizados sin la capability", async () => {
      const pipeline = createMockPipeline({
        user: { id: unauthorizedUserId, role: "ADMIN" } as any,
        params: { guestId: "99" } as any,
        body: { reasonCode: "AUDIT" },
      });

      await AppointmentsController.applyLegalHold(pipeline.req, pipeline.res, pipeline.next);

      expect(pipeline.getStatus()).toBe(403);
      expect(pipeline.getBody().message).toMatch(/No autorizado para ejecutar la acción de retención/);
    });

    it("POST /guests/:guestId/hold permite la retención a usuarios con la capability y genera holdId", async () => {
      const pipeline = createMockPipeline({
        user: { id: authorizedUserId, role: "ADMIN" } as any,
        params: { guestId: "99" } as any,
        body: { reasonCode: "TAX_INVESTIGATION", reasonText: "Expediente #42" },
      });

      await AppointmentsController.applyLegalHold(pipeline.req, pipeline.res, pipeline.next);

      expect(pipeline.getStatus()).toBe(201);
      expect(pipeline.getBody().holdId).toBeDefined();

      const holdId = pipeline.getBody().holdId;

      // Liberar la retención
      const releasePipeline = createMockPipeline({
        user: { id: authorizedUserId, role: "ADMIN" } as any,
        params: { guestId: "99" } as any,
        body: { holdId, reasonCode: "SETTLED" },
      });

      await AppointmentsController.releaseLegalHold(
        releasePipeline.req,
        releasePipeline.res,
        releasePipeline.next,
      );

      expect(releasePipeline.getStatus()).toBe(200);
      expect(releasePipeline.getBody().message).toMatch(/liberada exitosamente/);
    });

    it("POST /guests/:guestId/retry rechaza sin capability (403) y permite con capability (200)", async () => {
      const unauthPipeline = createMockPipeline({
        user: { id: unauthorizedUserId, role: "OWNER" } as any,
        params: { guestId: "99" } as any,
        body: { reasonCode: "RETRY_JOB" },
      });

      await AppointmentsController.retryRetentionJob(
        unauthPipeline.req,
        unauthPipeline.res,
        unauthPipeline.next,
      );
      expect(unauthPipeline.getStatus()).toBe(403);

      const authPipeline = createMockPipeline({
        user: { id: authorizedUserId, role: "ADMIN" } as any,
        params: { guestId: "99" } as any,
        body: { reasonCode: "RETRY_JOB" },
      });

      await AppointmentsController.retryRetentionJob(
        authPipeline.req,
        authPipeline.res,
        authPipeline.next,
      );
      expect(authPipeline.getStatus()).toBe(200);
      expect(authPipeline.getBody().message).toMatch(/reactivado exitosamente/);
    });
  });
});
