import crypto from "crypto";
import { describe, expect, it, vi } from "vitest";
import { CreateGuestAppointmentUseCase } from "@/modules/appointments/application/use-cases/guest/create-guest-appointment.use-case";
import {
  IdempotencyKeyRequiredError,
  IdempotencyPayloadConflictError,
  IdempotencyProcessingConflictError,
  InvalidIdempotencyKeyError,
  RateLimitExceededError,
} from "@/modules/appointments/domain/appointment-errors";
import { CreateGuestAppointmentDTO } from "@/modules/appointments/appointments.dto";
import { computePayloadHash } from "@/modules/appointments/application/use-cases/idempotency/payload-hasher";
import { TransactionContext, TransactionRunner } from "@/shared/types/transaction-context";

describe("Caso de Uso: Crear Cita Guest con Idempotencia (D0-2)", () => {
  const sampleData: CreateGuestAppointmentDTO = {
    professionalProfileId: 10,
    serviceId: 2,
    date: "2026-12-05",
    startMin: 600,
    guestName: "Ana Invitada",
    guestEmail: "ana@test.com",
    guestPhone: "555-9999",
  };

  const sampleAppointmentDTO = {
    id: 501,
    date: "2026-12-05T00:00:00.000Z",
    startMin: 600,
    endMin: 630,
    status: "PENDING",
    snapshotStatus: "VERIFIED" as const,
    service: {
      id: 2,
      name: "Consulta",
      description: "Consulta médica",
      durationMin: 30,
      price: "250.00",
      currency: "MXN",
      valueSource: "HISTORICAL_SNAPSHOT" as const,
    },
    professional: {
      id: 10,
      name: "Dr. Roberto",
      user: { id: 100, email: "dr@test.com" },
    },
  };

  const dummyTx = { __mockTx: true } as unknown as TransactionContext;
  const dummyTxRunner: TransactionRunner = {
    run: async <T>(fn: (tx: TransactionContext) => Promise<T>): Promise<T> => fn(dummyTx),
  };
  const noOutbox = { enqueueCreated: async () => {}, enqueue: async () => {} };

  function createValidKey(): string {
    return crypto.randomBytes(32).toString("base64url");
  }

  it("rechaza si falta el encabezado Idempotency-Key", async () => {
    const useCase = new CreateGuestAppointmentUseCase(
      { consume: async () => ({ allowed: true, remaining: 4 }) },
      { claimOrTakeoverKey: async () => ({ outcome: "ACQUIRED", recordId: 1 }), findCommitted: async () => null, completeKey: async () => {} },
      { upsertEligibility: async () => {} } as any,
      { book: async () => null },
      dummyTxRunner,
      { lockForBooking: async () => {} },
      noOutbox,
    );

    await expect(
      useCase.execute({
        tenantId: 1,
        ip: "127.0.0.1",
        idempotencyKeyHeader: "",
        data: sampleData,
      }),
    ).rejects.toThrow(IdempotencyKeyRequiredError);
  });

  it("rechaza si la clave de idempotencia no es válida en base64url o tamaño", async () => {
    const useCase = new CreateGuestAppointmentUseCase(
      { consume: async () => ({ allowed: true, remaining: 4 }) },
      { claimOrTakeoverKey: async () => ({ outcome: "ACQUIRED", recordId: 1 }), findCommitted: async () => null, completeKey: async () => {} },
      { upsertEligibility: async () => {} } as any,
      { book: async () => null },
      dummyTxRunner,
      { lockForBooking: async () => {} },
      noOutbox,
    );

    await expect(
      useCase.execute({
        tenantId: 1,
        ip: "127.0.0.1",
        idempotencyKeyHeader: "invalid_key",
        data: sampleData,
      }),
    ).rejects.toThrow(InvalidIdempotencyKeyError);
  });

  it("bloquea y lanza RateLimitExceededError si el rate limiter distribuido rechaza", async () => {
    const useCase = new CreateGuestAppointmentUseCase(
      { consume: async () => ({ allowed: false, remaining: 0, retryAfterSeconds: 30 }) },
      { claimOrTakeoverKey: async () => ({ outcome: "ACQUIRED", recordId: 1 }), findCommitted: async () => null, completeKey: async () => {} },
      { upsertEligibility: async () => {} } as any,
      { book: async () => null },
      dummyTxRunner,
      { lockForBooking: async () => {} },
      noOutbox,
    );

    await expect(
      useCase.execute({
        tenantId: 1,
        ip: "127.0.0.1",
        idempotencyKeyHeader: createValidKey(),
        data: sampleData,
      }),
    ).rejects.toThrow(RateLimitExceededError);
  });

  it("flujo exitoso: adquiere clave, reserva cita, actualiza retención y completa la clave dentro de la misma transacción", async () => {
    const order: string[] = [];
    const claimSpy = vi.fn(async () => { order.push("claim"); return { outcome: "ACQUIRED" as const, recordId: 123 }; });
    const completeKeySpy = vi.fn(async () => { order.push("complete"); });
    const upsertEligibilitySpy = vi.fn(async () => { order.push("retention"); });
    const bookSpy = vi.fn(async () => {
      order.push("book");
      return {
      appointment: sampleAppointmentDTO,
      guestId: 77,
      endsAt: new Date("2026-12-05T10:30:00.000Z"),
      };
    });

    const useCase = new CreateGuestAppointmentUseCase(
      { consume: async () => ({ allowed: true, remaining: 4 }) },
      {
        claimOrTakeoverKey: claimSpy,
        findCommitted: async () => null,
        completeKey: completeKeySpy,
      },
      { upsertEligibility: upsertEligibilitySpy } as any,
      { book: bookSpy },
      dummyTxRunner,
      { lockForBooking: vi.fn(async (_profileId, _serviceId, tx) => {
        expect(tx).toBe(dummyTx);
        order.push("lock-profile-service");
      }) },
      { enqueueCreated: vi.fn(async (event, context) => {
        expect(context).toBe(dummyTx);
        expect(event).toEqual({ appointmentId: 501, clientUserId: null, professionalUserId: 100 });
        order.push("outbox");
      }), enqueue: vi.fn(async () => {}) },
    );

    const result = await useCase.execute({
      tenantId: 1,
      ip: "127.0.0.1",
      idempotencyKeyHeader: createValidKey(),
      data: sampleData,
    });

    expect(result).not.toBeNull();
    expect(result!.type).toBe("CREATED");
    if (result!.type === "CREATED") {
      expect(result!.appointment.id).toBe(501);
    }

    expect(claimSpy).toHaveBeenCalledWith(expect.any(Object), dummyTx);
    expect(bookSpy).toHaveBeenCalledWith(1, sampleData, dummyTx);
    expect(upsertEligibilitySpy).toHaveBeenCalledWith(77, expect.any(Date), dummyTx);
    expect(completeKeySpy).toHaveBeenCalledWith(123, 501, dummyTx);
    expect(order).toEqual(["claim", "lock-profile-service", "book", "outbox", "retention", "complete"]);
  });

  it("si la reserva no procede (booking null), la transacción revierte y no se completa la clave de idempotencia", async () => {
    const claimSpy = vi.fn().mockResolvedValue({ outcome: "ACQUIRED", recordId: 456 });
    const completeKeySpy = vi.fn();
    const upsertEligibilitySpy = vi.fn();
    const bookSpy = vi.fn().mockResolvedValue(null);

    let rolledBack = false;
    const rollbackAwareTxRunner: TransactionRunner = {
      run: async <T>(fn: (tx: TransactionContext) => Promise<T>): Promise<T> => {
        try {
          return await fn(dummyTx);
        } catch (err) {
          rolledBack = true;
          throw err;
        }
      },
    };

    const useCase = new CreateGuestAppointmentUseCase(
      { consume: async () => ({ allowed: true, remaining: 4 }) },
      {
        claimOrTakeoverKey: claimSpy,
        findCommitted: async () => null,
        completeKey: completeKeySpy,
      },
      { upsertEligibility: upsertEligibilitySpy } as any,
      { book: bookSpy },
      rollbackAwareTxRunner,
      { lockForBooking: async () => {} },
      noOutbox,
    );

    const result = await useCase.execute({
      tenantId: 1,
      ip: "127.0.0.1",
      idempotencyKeyHeader: createValidKey(),
      data: sampleData,
    });

    expect(result).toBeNull();
    expect(rolledBack).toBe(true);
    expect(completeKeySpy).not.toHaveBeenCalled();
    expect(upsertEligibilitySpy).not.toHaveBeenCalled();
  });

  it("flujo replay: ante misma key vigente y mismo payload, responde 200 replay con solo appointmentId", async () => {
    const validKey = createValidKey();
    const { payloadHash } = computePayloadHash({
      tenantId: 1,
      operation: "create-guest",
      professionalProfileId: sampleData.professionalProfileId,
      serviceId: sampleData.serviceId,
      date: sampleData.date,
      startMin: sampleData.startMin,
      notes: null,
      guestName: sampleData.guestName,
      guestEmail: sampleData.guestEmail ?? null,
      guestPhone: sampleData.guestPhone ?? null,
    });

    const useCase = new CreateGuestAppointmentUseCase(
      { consume: async () => ({ allowed: true, remaining: 4 }) },
      {
        claimOrTakeoverKey: async () => ({ outcome: "CONFLICT" }),
        findCommitted: async () => ({
          id: 99,
          tenantId: 1,
          operation: "create-guest",
          keyHash: "some_hash",
          payloadHash,
          payloadHashKeyVersion: 1,
          state: "COMPLETED",
          appointmentId: 501,
          expiresAt: new Date(Date.now() + 86400000),
        }),
        completeKey: async () => {},
      },
      { upsertEligibility: async () => {} } as any,
      { book: async () => null },
      dummyTxRunner,
      { lockForBooking: async () => {} },
      noOutbox,
    );

    const result = await useCase.execute({
      tenantId: 1,
      ip: "127.0.0.1",
      idempotencyKeyHeader: validKey,
      data: sampleData,
    });

    expect(result).not.toBeNull();
    expect(result!.type).toBe("REPLAY");
    if (result!.type === "REPLAY") {
      expect(result!.appointmentId).toBe(501);
    }
  });

  it("flujo conflicto: ante misma key vigente y distinto payload, lanza IdempotencyPayloadConflictError (409)", async () => {
    const validKey = createValidKey();

    const useCase = new CreateGuestAppointmentUseCase(
      { consume: async () => ({ allowed: true, remaining: 4 }) },
      {
        claimOrTakeoverKey: async () => ({ outcome: "CONFLICT" }),
        findCommitted: async () => ({
          id: 99,
          tenantId: 1,
          operation: "create-guest",
          keyHash: "some_hash",
          payloadHash: "different_hash_from_another_payload",
          payloadHashKeyVersion: 1,
          state: "COMPLETED",
          appointmentId: 501,
          expiresAt: new Date(Date.now() + 86400000),
        }),
        completeKey: async () => {},
      },
      { upsertEligibility: async () => {} } as any,
      { book: async () => null },
      dummyTxRunner,
      { lockForBooking: async () => {} },
      noOutbox,
    );

    await expect(
      useCase.execute({
        tenantId: 1,
        ip: "127.0.0.1",
        idempotencyKeyHeader: validKey,
        data: sampleData,
      }),
    ).rejects.toThrow(IdempotencyPayloadConflictError);
  });

  it("flujo carrera: ante clave en estado PROCESSING, lanza IdempotencyProcessingConflictError (409)", async () => {
    const validKey = createValidKey();

    const useCase = new CreateGuestAppointmentUseCase(
      { consume: async () => ({ allowed: true, remaining: 4 }) },
      {
        claimOrTakeoverKey: async () => ({ outcome: "CONFLICT" }),
        findCommitted: async () => ({
          id: 99,
          tenantId: 1,
          operation: "create-guest",
          keyHash: "some_hash",
          payloadHash: "hash",
          payloadHashKeyVersion: 1,
          state: "PROCESSING",
          appointmentId: null,
          expiresAt: new Date(Date.now() + 86400000),
        }),
        completeKey: async () => {},
      },
      { upsertEligibility: async () => {} } as any,
      { book: async () => null },
      dummyTxRunner,
      { lockForBooking: async () => {} },
      noOutbox,
    );

    await expect(
      useCase.execute({
        tenantId: 1,
        ip: "127.0.0.1",
        idempotencyKeyHeader: validKey,
        data: sampleData,
      }),
    ).rejects.toThrow(IdempotencyProcessingConflictError);
  });
});
