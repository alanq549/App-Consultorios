import { describe, expect, it, vi } from "vitest";
import {
  BookingHold,
  BOOKING_HOLD_DURATION_MS,
  BOOKING_HOLD_CONCILIATION_WINDOW_MS,
  BookingHoldCommercialSnapshot,
  BookingHoldSlot,
  CollectionPolicySnapshot,
  CreateBookingHoldUseCase,
  ExpireBookingHoldUseCase,
  ConsumeBookingHoldUseCase,
  BookingHoldSlotOccupiedError,
  BookingHoldNotEligibleForConsumptionError,
  BookingHoldExpiredError,
  BookingHoldAlreadyConsumedError,
  InvalidBookingHoldCommercialSnapshotError,
  InvalidBookingHoldStatusTransitionError,
  validateUpdateIntentStatusInput,
  PaymentDomainError,
} from "../../src/modules/payments";
import { PayeeNotConfiguredError } from "../../src/modules/payments/domain/payment-errors";
import type { BookingHoldRepositoryPort, UpdateHoldStatusCasInput } from "../../src/modules/payments/application/ports/booking-hold-repository.port";
import type { BookingHoldSlotLockPort } from "../../src/modules/payments/application/ports/booking-hold-slot-lock.port";
import type { BookingHoldSlotValidatorPort } from "../../src/modules/payments/application/ports/booking-hold-slot-validator.port";
import type { PaymentUnitOfWorkPort } from "../../src/modules/payments/application/ports/payment-unit-of-work.port";
import type { TransactionContext } from "../../src/shared/types/transaction-context";

describe("Payments Domain — BookingHold Entity", () => {
  const policySnapshot: CollectionPolicySnapshot = {
    policyType: "TENANT_COLLECTS",
    precedence: "TENANT",
    policyVersion: 1,
    collectionAccountId: "coll-acc-tenant-01",
    effectiveFrom: new Date("2026-01-01T00:00:00.000Z"),
  };

  const slot: BookingHoldSlot = {
    professionalProfileId: 10,
    serviceId: 20,
    civilDate: "2026-12-01",
    appointmentDate: new Date("2026-12-01T00:00:00.000Z"),
    startMin: 600,
    endMin: 660,
    timeZone: "America/Mexico_City",
    startsAt: new Date("2026-12-01T16:00:00.000Z"),
    endsAt: new Date("2026-12-01T17:00:00.000Z"),
  };

  const commercialSnapshot: BookingHoldCommercialSnapshot = {
    serviceName: "Consulta General",
    serviceDescription: "Consulta médica presencial",
    price: "750.00",
    currency: "MXN",
    durationMin: 60,
    snapshotStatus: "VERIFIED",
  };

  it("calcula exactamente 10 minutos de TTL inicial y 15 minutos adicionales de ventana de conciliación", () => {
    const baseTime = new Date("2026-11-21T10:00:00.000Z");
    const hold = BookingHold.create({
      id: "hold-uuid-1",
      slot,
      commercialSnapshot,
      payeeScope: "TENANT",
      payeeId: 1,
      tenantId: 1,
      collectionPolicy: policySnapshot,
      now: baseTime,
    });

    expect(hold.status).toBe("HELD");
    expect(hold.version).toBe(1);
    expect(hold.createdAt.toISOString()).toBe("2026-11-21T10:00:00.000Z");

    // heldExpiresAt = 10 minutos después
    const expectedHeldExpiresAt = new Date(baseTime.getTime() + 10 * 60 * 1000);
    expect(hold.heldExpiresAt.toISOString()).toBe(expectedHeldExpiresAt.toISOString());
    expect(hold.heldExpiresAt.getTime() - hold.createdAt.getTime()).toBe(BOOKING_HOLD_DURATION_MS);

    // expiryPendingUntil = heldExpiresAt + 15 minutos = 25 minutos total
    const expectedExpiryPendingUntil = new Date(expectedHeldExpiresAt.getTime() + 15 * 60 * 1000);
    expect(hold.expiryPendingUntil.toISOString()).toBe(expectedExpiryPendingUntil.toISOString());
    expect(hold.expiryPendingUntil.getTime() - hold.heldExpiresAt.getTime()).toBe(
      BOOKING_HOLD_CONCILIATION_WINDOW_MS,
    );
  });

  it("congela inmutablemente el slot, commercialSnapshot y collectionPolicy", () => {
    const hold = BookingHold.create({
      id: "hold-uuid-2",
      slot,
      commercialSnapshot,
      payeeScope: "TENANT",
      payeeId: 1,
      tenantId: 1,
      collectionPolicy: policySnapshot,
    });

    expect(Object.isFrozen(hold.slot)).toBe(true);
    expect(Object.isFrozen(hold.commercialSnapshot)).toBe(true);
    expect(Object.isFrozen(hold.collectionPolicy)).toBe(true);

    expect(() => {
      // @ts-expect-error mutación prohibida
      hold.commercialSnapshot.price = "100.00";
    }).toThrow();
  });

  it("rechaza snapshots comerciales inválidos (precio no Decimal(10,2), no VERIFIED, moneda no soportada)", () => {
    expect(() => {
      BookingHold.create({
        id: "hold-bad-price",
        slot,
        commercialSnapshot: { ...commercialSnapshot, price: "750" }, // Sin decimales
        payeeScope: "TENANT",
        payeeId: 1,
        collectionPolicy: policySnapshot,
      });
    }).toThrow(InvalidBookingHoldCommercialSnapshotError);

    expect(() => {
      BookingHold.create({
        id: "hold-bad-status",
        slot,
        // @ts-expect-error estado inválido
        commercialSnapshot: { ...commercialSnapshot, snapshotStatus: "UNVERIFIED" },
        payeeScope: "TENANT",
        payeeId: 1,
        collectionPolicy: policySnapshot,
      });
    }).toThrow(InvalidBookingHoldCommercialSnapshotError);

    expect(() => {
      BookingHold.create({
        id: "hold-bad-currency",
        slot,
        // @ts-expect-error moneda no soportada
        commercialSnapshot: { ...commercialSnapshot, currency: "USD" },
        payeeScope: "TENANT",
        payeeId: 1,
        collectionPolicy: policySnapshot,
      });
    }).toThrow(InvalidBookingHoldCommercialSnapshotError);
  });

  describe("canBeConsumed y markConsumed", () => {
    it("permite consumo si approvedAt <= heldExpiresAt y now <= expiryPendingUntil", () => {
      const baseTime = new Date("2026-11-21T10:00:00.000Z");
      const hold = BookingHold.create({
        id: "hold-uuid-consume",
        slot,
        commercialSnapshot,
        payeeScope: "TENANT",
        payeeId: 1,
        collectionPolicy: policySnapshot,
        now: baseTime,
      });

      // Aprobado a los 8 minutos (dentro del TTL de 10 min)
      const approvedAt = new Date(baseTime.getTime() + 8 * 60 * 1000);
      // Procesado a los 18 minutos (dentro de la ventana de gracia de 25 min)
      const now = new Date(baseTime.getTime() + 18 * 60 * 1000);

      expect(hold.canBeConsumed(now, approvedAt)).toBe(true);

      hold.markConsumed(now, approvedAt);
      expect(hold.status).toBe("CONSUMED");
      expect(hold.consumedAt?.toISOString()).toBe(now.toISOString());
      expect(hold.version).toBe(2);

      // Idempotente en llamadas repetidas
      expect(() => hold.markConsumed(now, approvedAt)).not.toThrow();
    });

    it("rechaza consumo si approvedAt > heldExpiresAt, aun si se procesa antes de expiryPendingUntil", () => {
      const baseTime = new Date("2026-11-21T10:00:00.000Z");
      const hold = BookingHold.create({
        id: "hold-late-approved",
        slot,
        commercialSnapshot,
        payeeScope: "TENANT",
        payeeId: 1,
        collectionPolicy: policySnapshot,
        now: baseTime,
      });

      // Aprobado a los 11 minutos (después del TTL de 10 min)
      const approvedAt = new Date(baseTime.getTime() + 11 * 60 * 1000);
      const now = new Date(baseTime.getTime() + 12 * 60 * 1000);

      expect(hold.canBeConsumed(now, approvedAt)).toBe(false);

      expect(() => {
        hold.markConsumed(now, approvedAt);
      }).toThrow(BookingHoldNotEligibleForConsumptionError);
    });

    it("rechaza consumo si approvedAt es futuro con respecto a now (approvedAt > now)", () => {
      const baseTime = new Date("2026-11-21T10:00:00.000Z");
      const hold = BookingHold.create({
        id: "hold-future-approved",
        slot,
        commercialSnapshot,
        payeeScope: "TENANT",
        payeeId: 1,
        collectionPolicy: policySnapshot,
        now: baseTime,
      });

      // approvedAt dice ser a los 7 minutos, pero now apenas son 5 minutos
      const now = new Date(baseTime.getTime() + 5 * 60 * 1000);
      const approvedAt = new Date(baseTime.getTime() + 7 * 60 * 1000);

      expect(hold.canBeConsumed(now, approvedAt)).toBe(false);

      expect(() => {
        hold.markConsumed(now, approvedAt);
      }).toThrow(BookingHoldNotEligibleForConsumptionError);
    });

    it("rechaza consumo si now > expiryPendingUntil, aun si approvedAt <= heldExpiresAt", () => {
      const baseTime = new Date("2026-11-21T10:00:00.000Z");
      const hold = BookingHold.create({
        id: "hold-too-late-now",
        slot,
        commercialSnapshot,
        payeeScope: "TENANT",
        payeeId: 1,
        collectionPolicy: policySnapshot,
        now: baseTime,
      });

      // Aprobado a los 5 minutos (válido)
      const approvedAt = new Date(baseTime.getTime() + 5 * 60 * 1000);
      // Pero procesado a los 26 minutos (después de los 25 minutos de expiryPendingUntil)
      const now = new Date(baseTime.getTime() + 26 * 60 * 1000);

      expect(hold.canBeConsumed(now, approvedAt)).toBe(false);

      expect(() => {
        hold.markConsumed(now, approvedAt);
      }).toThrow(BookingHoldNotEligibleForConsumptionError);
    });
  });

  describe("Transiciones de ciclo de vida y terminalidad", () => {
    it("permite pasar de HELD a EXPIRY_PENDING cuando now >= heldExpiresAt y now <= expiryPendingUntil", () => {
      const baseTime = new Date("2026-11-21T10:00:00.000Z");
      const hold = BookingHold.create({
        id: "hold-grace",
        slot,
        commercialSnapshot,
        payeeScope: "TENANT",
        payeeId: 1,
        collectionPolicy: policySnapshot,
        now: baseTime,
      });

      // Intento a los 10m y 1s
      const afterTtl = new Date(baseTime.getTime() + 10 * 60 * 1000 + 1000);
      hold.markExpiryPending(afterTtl);
      expect(hold.status).toBe("EXPIRY_PENDING");
      expect(hold.version).toBe(2);

      // Idempotente
      expect(() => hold.markExpiryPending(afterTtl)).not.toThrow();
    });

    it("rechaza EXPIRY_PENDING si now < heldExpiresAt", () => {
      const baseTime = new Date("2026-11-21T10:00:00.000Z");
      const hold = BookingHold.create({
        id: "hold-too-early-grace",
        slot,
        commercialSnapshot,
        payeeScope: "TENANT",
        payeeId: 1,
        collectionPolicy: policySnapshot,
        now: baseTime,
      });

      const beforeTtl = new Date(baseTime.getTime() + 5 * 60 * 1000);
      expect(() => hold.markExpiryPending(beforeTtl)).toThrow(PaymentDomainError);
    });

    it("permite expirar a EXPIRED y liberar slot desde HELD o EXPIRY_PENDING", () => {
      const baseTime = new Date("2026-11-21T10:00:00.000Z");
      const hold = BookingHold.create({
        id: "hold-to-expire",
        slot,
        commercialSnapshot,
        payeeScope: "TENANT",
        payeeId: 1,
        collectionPolicy: policySnapshot,
        now: baseTime,
      });

      const expiredTime = new Date(baseTime.getTime() + 26 * 60 * 1000);
      hold.markExpired(expiredTime, "TTL y ventana de conciliación vencidos");

      expect(hold.status).toBe("EXPIRED");
      expect(hold.releasedAt?.toISOString()).toBe(expiredTime.toISOString());

      // Idempotente
      expect(() => hold.markExpired(expiredTime)).not.toThrow();
    });

    it("rechaza expiración prematura desde HELD antes de expiryPendingUntil sin motivo definitivo", () => {
      const baseTime = new Date("2026-11-21T10:00:00.000Z");
      const hold = BookingHold.create({
        id: "hold-premature",
        slot,
        commercialSnapshot,
        payeeScope: "TENANT",
        payeeId: 1,
        collectionPolicy: policySnapshot,
        now: baseTime,
      });

      // Intento a los 5 minutos (dentro del TTL)
      expect(() => hold.markExpired(new Date(baseTime.getTime() + 5 * 60 * 1000))).toThrow(
        PaymentDomainError,
      );

      // Intento a los 15 minutos (dentro de la ventana de gracia)
      expect(() => hold.markExpired(new Date(baseTime.getTime() + 15 * 60 * 1000))).toThrow(
        PaymentDomainError,
      );

      // Con motivo definitivo (PAYMENT_REJECTED) se permite expiración anticipada
      expect(() =>
        hold.markExpired(new Date(baseTime.getTime() + 5 * 60 * 1000), "PAYMENT_REJECTED"),
      ).not.toThrow();
      expect(hold.status).toBe("EXPIRED");
    });

    it("bloquea cualquier transición posterior desde estados terminales (EXPIRED y CONSUMED)", () => {
      const baseTime = new Date("2026-11-21T10:00:00.000Z");
      const holdExpired = BookingHold.create({
        id: "hold-terminal-expired",
        slot,
        commercialSnapshot,
        payeeScope: "TENANT",
        payeeId: 1,
        collectionPolicy: policySnapshot,
        now: baseTime,
      });
      holdExpired.markExpired(new Date(baseTime.getTime() + 26 * 60 * 1000));

      // No puede transicionar desde EXPIRED hacia CONSUMED ni EXPIRY_PENDING
      expect(() => {
        holdExpired.markConsumed(new Date(), new Date(baseTime.getTime() + 2 * 60 * 1000));
      }).toThrow(BookingHoldExpiredError);

      expect(() => {
        holdExpired.markExpiryPending(new Date(baseTime.getTime() + 11 * 60 * 1000));
      }).toThrow(BookingHoldExpiredError);

      const holdConsumed = BookingHold.create({
        id: "hold-terminal-consumed",
        slot,
        commercialSnapshot,
        payeeScope: "TENANT",
        payeeId: 1,
        collectionPolicy: policySnapshot,
        now: baseTime,
      });
      holdConsumed.markConsumed(
        new Date(baseTime.getTime() + 5 * 60 * 1000),
        new Date(baseTime.getTime() + 4 * 60 * 1000),
      );

      // No puede transicionar desde CONSUMED hacia EXPIRED ni EXPIRY_PENDING
      expect(() => {
        holdConsumed.markExpired(new Date());
      }).toThrow(BookingHoldAlreadyConsumedError);

      expect(() => {
        holdConsumed.markExpiryPending(new Date(baseTime.getTime() + 11 * 60 * 1000));
      }).toThrow(BookingHoldAlreadyConsumedError);
    });
  });
});

describe("Payments CAS Adapter Runtime Guard", () => {
  it("valida en runtime que la evidencia no esté vacía al resolver desde RECONCILIATION_REQUIRED", () => {
    // Válido con evidencia con contenido real
    expect(() => {
      validateUpdateIntentStatusInput({
        intentId: "intent-1",
        expectedStatus: "RECONCILIATION_REQUIRED",
        newStatus: "RESOLVED",
        expectedVersion: 2,
        commandId: "cmd-rec-01",
        reasonCode: "MANUAL_RECONCILIATION_APPROVED",
        evidence: "Ticket #4562 - Cobro validado en portal de Mercado Pago con ID 987654",
      });
    }).not.toThrow();

    // Inválido con evidencia vacía o espacios
    expect(() => {
      validateUpdateIntentStatusInput({
        intentId: "intent-1",
        expectedStatus: "RECONCILIATION_REQUIRED",
        newStatus: "RESOLVED",
        expectedVersion: 2,
        commandId: "cmd-rec-01",
        reasonCode: "MANUAL_RECONCILIATION_APPROVED",
        evidence: "",
      });
    }).toThrow(/La evidencia operativa es obligatoria y no puede estar vacía/);

    expect(() => {
      validateUpdateIntentStatusInput({
        intentId: "intent-1",
        expectedStatus: "RECONCILIATION_REQUIRED",
        newStatus: "RESOLVED",
        expectedVersion: 2,
        commandId: "cmd-rec-01",
        reasonCode: "MANUAL_RECONCILIATION_APPROVED",
        evidence: "    ",
      });
    }).toThrow(/La evidencia operativa es obligatoria y no puede estar vacía/);

    // Transición regular desde OPEN permite evidencia omitida o nula
    expect(() => {
      validateUpdateIntentStatusInput({
        intentId: "intent-2",
        expectedStatus: "OPEN",
        newStatus: "RESOLVED",
        expectedVersion: 1,
        commandId: "cmd-open-01",
        reasonCode: "PAYMENT_CONFIRMED",
        evidence: null,
      });
    }).not.toThrow();
  });
});

describe("Payments Application — BookingHold Use Cases & Concurrency", () => {
  const policySnapshot: CollectionPolicySnapshot = {
    policyType: "TENANT_COLLECTS",
    precedence: "TENANT",
    policyVersion: 1,
    collectionAccountId: "coll-acc-tenant-01",
    effectiveFrom: new Date("2026-01-01T00:00:00.000Z"),
  };

  const slot: BookingHoldSlot = {
    professionalProfileId: 10,
    serviceId: 20,
    civilDate: "2026-12-01",
    appointmentDate: new Date("2026-12-01T00:00:00.000Z"),
    startMin: 600,
    endMin: 660,
    timeZone: "America/Mexico_City",
    startsAt: new Date("2026-12-01T16:00:00.000Z"),
    endsAt: new Date("2026-12-01T17:00:00.000Z"),
  };

  const commercialSnapshot: BookingHoldCommercialSnapshot = {
    serviceName: "Consulta General",
    serviceDescription: "Consulta médica presencial",
    price: "750.00",
    currency: "MXN",
    durationMin: 60,
    snapshotStatus: "VERIFIED",
  };

  // Mock in-memory repository with CAS simulation
  class InMemoryBookingHoldRepository implements BookingHoldRepositoryPort {
    public holds = new Map<string, BookingHold>();
    public casAttempts = 0;

    async saveHold(hold: BookingHold, _tx?: TransactionContext): Promise<void> {
      this.holds.set(hold.id, hold);
    }

    async findHoldById(id: string, _tx?: TransactionContext): Promise<BookingHold | null> {
      return this.holds.get(id) ?? null;
    }

    async findHoldByIdempotencyKey(
      params: { tenantId?: number | null; idempotencyKey: string },
      _tx?: TransactionContext,
    ): Promise<BookingHold | null> {
      for (const hold of this.holds.values()) {
        if (
          hold.idempotencyKey === params.idempotencyKey &&
          (hold.tenantId ?? null) === (params.tenantId ?? null)
        ) {
          return hold;
        }
      }
      return null;
    }

    async findActiveHoldForSlot(
      params: { professionalProfileId: number; startsAt: Date; endsAt: Date; excludeHoldId?: string },
      _tx?: TransactionContext,
    ): Promise<BookingHold | null> {
      for (const hold of this.holds.values()) {
        if (params.excludeHoldId && hold.id === params.excludeHoldId) continue;
        if (hold.slot.professionalProfileId !== params.professionalProfileId) continue;
        if (hold.status !== "HELD" && hold.status !== "EXPIRY_PENDING") continue;

        // Invariante de solapamiento de intervalos
        if (
          hold.slot.startsAt.getTime() < params.endsAt.getTime() &&
          hold.slot.endsAt.getTime() > params.startsAt.getTime()
        ) {
          return hold;
        }
      }
      return null;
    }

    async updateHoldStatusWithCas(
      input: UpdateHoldStatusCasInput,
      _tx?: TransactionContext,
    ): Promise<boolean> {
      this.casAttempts++;
      const existing = this.holds.get(input.holdId);
      if (!existing) return false;

      // Validación CAS: estado y versión esperados deben coincidir exactamente
      if (existing.status !== input.expectedStatus || existing.version !== input.expectedVersion) {
        return false;
      }

      const isTerminal = input.newStatus === "CONSUMED" || input.newStatus === "EXPIRED";
      // Aplicar actualización atómica
      const updated = BookingHold.rehydrate({
        id: existing.id,
        slot: existing.slot,
        commercialSnapshot: existing.commercialSnapshot,
        payeeScope: existing.payeeScope,
        payeeId: existing.payeeId,
        tenantId: existing.tenantId,
        affiliationId: existing.affiliationId,
        collectionPolicy: existing.collectionPolicy,
        clientUserId: existing.clientUserId,
        guestIdentity: isTerminal ? null : existing.guestIdentity,
        guestAccessTokenHash: existing.guestAccessTokenHash,
        idempotencyKey: existing.idempotencyKey ?? undefined,
        status: input.newStatus,
        heldExpiresAt: existing.heldExpiresAt,
        expiryPendingUntil: existing.expiryPendingUntil,
        consumedAt: input.consumedAt ?? existing.consumedAt,
        releasedAt: input.releasedAt ?? existing.releasedAt,
        createdAt: existing.createdAt,
        updatedAt: new Date(),
        version: existing.version + 1,
      });

      this.holds.set(input.holdId, updated);
      return true;
    }
  }

  const dummyUow: PaymentUnitOfWorkPort = {
    async runInTransaction<T>(work: (tx: TransactionContext) => Promise<T>): Promise<T> {
      return work({} as TransactionContext);
    },
  };

  it("CreateBookingHoldUseCase adquiere lock compartido, valida slot y persiste el hold", async () => {
    const lockMock: BookingHoldSlotLockPort = {
      lockSlotForHold: vi.fn().mockResolvedValue(undefined),
    };
    const catalogMock = {
      getBookableService: vi.fn().mockResolvedValue({
        id: 20,
        professionalProfileId: 10,
        affiliationId: 1,
        name: "Consulta General",
        description: "Consulta médica presencial",
        durationMin: 60,
        price: "750.00",
        currency: "MXN",
        specialtyId: 5,
      }),
    };
    const timeZoneMock = {
      getTimeZone: vi.fn().mockResolvedValue("America/Mexico_City"),
    };
    const validatorMock: BookingHoldSlotValidatorPort = {
      validateSlot: vi.fn().mockResolvedValue(undefined),
    };
    const repo = new InMemoryBookingHoldRepository();

    const useCase = new CreateBookingHoldUseCase(
      lockMock,
      catalogMock,
      timeZoneMock,
      validatorMock,
      repo,
      dummyUow,
    );

    const hold = await useCase.execute({
      professionalProfileId: 10,
      serviceId: 20,
      date: "2032-12-01",
      startMin: 600,
      tenantId: 1,
    });

    expect(lockMock.lockSlotForHold).toHaveBeenCalledWith(10, 20, expect.anything());
    expect(validatorMock.validateSlot).toHaveBeenCalled();
    expect(hold.id).toBeDefined();
    expect(hold.status).toBe("HELD");
    expect(hold.commercialSnapshot.price).toBe("750.00");
    expect(repo.holds.get(hold.id)).toBeDefined();
  });

  it("CreateBookingHoldUseCase maneja idempotencia con la misma key de forma segura", async () => {
    const lockMock: BookingHoldSlotLockPort = {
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
    const validatorMock: BookingHoldSlotValidatorPort = {
      validateSlot: vi.fn().mockResolvedValue(undefined),
    };
    const repo = new InMemoryBookingHoldRepository();

    const useCase = new CreateBookingHoldUseCase(
      lockMock,
      catalogMock,
      timeZoneMock,
      validatorMock,
      repo,
      dummyUow,
    );

    const hold1 = await useCase.execute({
      professionalProfileId: 10,
      serviceId: 20,
      date: "2032-12-01",
      startMin: 600,
      tenantId: 1,
      idempotencyKey: "client-key-123",
    });

    // Replay idempotente con la misma clave y los mismos parámetros
    const hold2 = await useCase.execute({
      professionalProfileId: 10,
      serviceId: 20,
      date: "2032-12-01",
      startMin: 600,
      tenantId: 1,
      idempotencyKey: "client-key-123",
    });

    expect(hold2.id).toBe(hold1.id);

    // Mapeo con clave repetida pero parámetros diferentes: lanza error de conflicto
    await expect(
      useCase.execute({
        professionalProfileId: 10,
        serviceId: 20,
        date: "2032-12-01",
        startMin: 720, // Minuto distinto
        tenantId: 1,
        idempotencyKey: "client-key-123",
      }),
    ).rejects.toThrow(PaymentDomainError);
  });

  it("CreateBookingHoldUseCase rechaza colisión de clave de idempotencia en slot solapado si difieren los parámetros", async () => {
    const lockMock: BookingHoldSlotLockPort = {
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
    const validatorMock: BookingHoldSlotValidatorPort = {
      validateSlot: vi.fn().mockResolvedValue(undefined),
    };
    const repo = new InMemoryBookingHoldRepository();

    const useCase = new CreateBookingHoldUseCase(
      lockMock,
      catalogMock,
      timeZoneMock,
      validatorMock,
      repo,
      dummyUow,
    );

    // Solicitud 1: crea el hold (600 a 660)
    await useCase.execute({
      professionalProfileId: 10,
      serviceId: 20,
      date: "2032-12-01",
      startMin: 600,
      tenantId: 1,
      idempotencyKey: "overlap-key-diff",
    });

    // Solicitud 2: misma clave pero se solapa (ej. startMin 630 para un servicio de 60 min)
    await expect(
      useCase.execute({
        professionalProfileId: 10,
        serviceId: 20,
        date: "2032-12-01",
        startMin: 630, // Parámetro diferente pero horario solapado
        tenantId: 1,
        idempotencyKey: "overlap-key-diff",
      }),
    ).rejects.toThrow(PaymentDomainError);
  });

  it("CreateBookingHoldUseCase rechaza colisión de clave de idempotencia si coincide el slot pero difiere la identidad del participante", async () => {
    const lockMock: BookingHoldSlotLockPort = {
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
    const validatorMock: BookingHoldSlotValidatorPort = {
      validateSlot: vi.fn().mockResolvedValue(undefined),
    };
    const repo = new InMemoryBookingHoldRepository();

    const useCase = new CreateBookingHoldUseCase(
      lockMock,
      catalogMock,
      timeZoneMock,
      validatorMock,
      repo,
      dummyUow,
    );

    // Solicitud 1: crea hold para guest "Ana Gómez"
    const hold1 = await useCase.execute({
      professionalProfileId: 10,
      serviceId: 20,
      date: "2032-12-01",
      startMin: 600,
      tenantId: 1,
      idempotencyKey: "guest-idemp-diff-test",
      guestIdentity: { name: "Ana Gómez", email: "ana@test.invalid", phone: "5512345678" },
    });
    expect(hold1.id).toBeDefined();

    // Replay 1 (idéntico): devuelve el mismo hold
    const replaySame = await useCase.execute({
      professionalProfileId: 10,
      serviceId: 20,
      date: "2032-12-01",
      startMin: 600,
      tenantId: 1,
      idempotencyKey: "guest-idemp-diff-test",
      guestIdentity: { name: "Ana Gómez", email: "ana@test.invalid", phone: "5512345678" },
    });
    expect(replaySame.id).toBe(hold1.id);

    // Replay 2 (mismo slot, misma clave, pero distinto nombre de guest): rechaza
    await expect(
      useCase.execute({
        professionalProfileId: 10,
        serviceId: 20,
        date: "2032-12-01",
        startMin: 600,
        tenantId: 1,
        idempotencyKey: "guest-idemp-diff-test",
        guestIdentity: { name: "Carlos López", email: "ana@test.invalid", phone: "5512345678" },
      }),
    ).rejects.toThrow(PaymentDomainError);

    // Replay 3 (mismo slot, misma clave, pero usuario registrado en vez de guest): rechaza
    await expect(
      useCase.execute({
        professionalProfileId: 10,
        serviceId: 20,
        date: "2032-12-01",
        startMin: 600,
        tenantId: 1,
        idempotencyKey: "guest-idemp-diff-test",
        clientUserId: 999,
      }),
    ).rejects.toThrow(PaymentDomainError);
  });

  it("CreateBookingHoldUseCase rechaza reservas simultáneas para el mismo slot (invariante de solapamiento)", async () => {
    const lockMock: BookingHoldSlotLockPort = {
      lockSlotForHold: vi.fn().mockResolvedValue(undefined),
    };
    const catalogMock = {
      getBookableService: vi.fn().mockResolvedValue({
        id: 20,
        professionalProfileId: 10,
        affiliationId: 1,
        name: "Consulta General",
        description: "Consulta médica presencial",
        durationMin: 60,
        price: "750.00",
        currency: "MXN",
        specialtyId: 5,
      }),
    };
    const timeZoneMock = {
      getTimeZone: vi.fn().mockResolvedValue("America/Mexico_City"),
    };
    const validatorMock: BookingHoldSlotValidatorPort = {
      validateSlot: vi.fn().mockResolvedValue(undefined),
    };
    const repo = new InMemoryBookingHoldRepository();
    const useCase = new CreateBookingHoldUseCase(
      lockMock,
      catalogMock,
      timeZoneMock,
      validatorMock,
      repo,
      dummyUow,
    );

    // Primera reserva exitosa
    await useCase.execute({
      professionalProfileId: 10,
      serviceId: 20,
      date: "2032-12-01",
      startMin: 600,
      tenantId: 1,
    });

    // Segunda reserva concurrente sobre el mismo slot
    await expect(
      useCase.execute({
        professionalProfileId: 10,
        serviceId: 20,
        date: "2032-12-01",
        startMin: 600,
        tenantId: 1,
      }),
    ).rejects.toThrow(BookingHoldSlotOccupiedError);
  });

  it("ExpireBookingHoldUseCase transiciona a EXPIRY_PENDING si el pago está pendiente y luego a EXPIRED liberando el slot", async () => {
    const lockMock: BookingHoldSlotLockPort = {
      lockSlotForHold: vi.fn().mockResolvedValue(undefined),
    };
    const repo = new InMemoryBookingHoldRepository();
    const expireUseCase = new ExpireBookingHoldUseCase(lockMock, repo, dummyUow);

    const baseTime = new Date("2026-11-21T10:00:00.000Z");
    const hold = BookingHold.create({
      id: "hold-lifecycle-1",
      slot,
      commercialSnapshot,
      payeeScope: "TENANT",
      payeeId: 1,
      collectionPolicy: policySnapshot,
      now: baseTime,
    });
    await repo.saveHold(hold);

    // 1. Antes de los 10 minutos: no expira
    const resultEarly = await expireUseCase.execute({
      holdId: "hold-lifecycle-1",
      now: new Date(baseTime.getTime() + 5 * 60 * 1000),
      commandId: "cmd-exp-1",
      reasonCode: "CRON_CHECK",
    });
    expect(resultEarly.success).toBe(false);
    expect(resultEarly.status).toBe("HELD");

    // 2. A los 11 minutos con estado PENDING: transiciona a EXPIRY_PENDING
    const resultPending = await expireUseCase.execute({
      holdId: "hold-lifecycle-1",
      now: new Date(baseTime.getTime() + 11 * 60 * 1000),
      providerStatus: "PENDING",
      commandId: "cmd-exp-2",
      reasonCode: "CRON_CHECK",
    });
    expect(resultPending.success).toBe(true);
    expect(resultPending.status).toBe("EXPIRY_PENDING");
    expect(resultPending.released).toBe(false);

    // 3. A los 26 minutos (ventana de conciliación vencida): transiciona a EXPIRED y libera el slot una sola vez
    const resultExpired = await expireUseCase.execute({
      holdId: "hold-lifecycle-1",
      now: new Date(baseTime.getTime() + 26 * 60 * 1000),
      commandId: "cmd-exp-3",
      reasonCode: "CRON_EXPIRED",
    });
    expect(resultExpired.success).toBe(true);
    expect(resultExpired.status).toBe("EXPIRED");
    expect(resultExpired.released).toBe(true);

    // 4. Verificación idempotente posterior: no libera nuevamente
    const resultRecheck = await expireUseCase.execute({
      holdId: "hold-lifecycle-1",
      now: new Date(baseTime.getTime() + 30 * 60 * 1000),
      commandId: "cmd-exp-4",
      reasonCode: "CRON_RECHECK",
    });
    expect(resultRecheck.status).toBe("EXPIRED");
    expect(resultRecheck.released).toBe(false);
  });

  it("ConsumeBookingHoldUseCase consume bajo lock y previene carreras concurrentes con CAS", async () => {
    const lockMock: BookingHoldSlotLockPort = {
      lockSlotForHold: vi.fn().mockResolvedValue(undefined),
    };
    const repo = new InMemoryBookingHoldRepository();
    const consumeUseCase = new ConsumeBookingHoldUseCase(lockMock, repo, dummyUow, {
      createFromConsumedHold: vi.fn().mockResolvedValue({ appointmentId: 1 }),
    });

    const baseTime = new Date("2026-11-21T10:00:00.000Z");
    const hold = BookingHold.create({
      id: "hold-race-consume",
      slot,
      commercialSnapshot,
      payeeScope: "TENANT",
      payeeId: 1,
      collectionPolicy: policySnapshot,
      now: baseTime,
    });
    await repo.saveHold(hold);

    const approvedAt = new Date(baseTime.getTime() + 5 * 60 * 1000); // 5 min (válido)
    const now = new Date(baseTime.getTime() + 8 * 60 * 1000); // 8 min (válido)

    // Primer consumo: exitoso
    const result1 = await consumeUseCase.execute({
      holdId: "hold-race-consume",
      approvedAt,
      now,
      commandId: "cmd-webhook-1",
      reasonCode: "WEBHOOK_PAYMENT_APPROVED",
    });
    expect(result1.success).toBe(true);
    expect(result1.status).toBe("CONSUMED");
    if (result1.success) {
      expect(result1.idempotent).toBe(false);
    }

    // Segundo consumo concurrente/repetido: idempotente
    const result2 = await consumeUseCase.execute({
      holdId: "hold-race-consume",
      approvedAt,
      now,
      commandId: "cmd-webhook-dup",
      reasonCode: "WEBHOOK_PAYMENT_APPROVED",
    });
    expect(result2.success).toBe(true);
    expect(result2.status).toBe("CONSUMED");
    if (result2.success) {
      expect(result2.idempotent).toBe(true);
    }
  });

  it("ConsumeBookingHoldUseCase rechaza consumo si approvedAt > heldExpiresAt y protege el slot", async () => {
    const lockMock: BookingHoldSlotLockPort = {
      lockSlotForHold: vi.fn().mockResolvedValue(undefined),
    };
    const repo = new InMemoryBookingHoldRepository();
    const consumeUseCase = new ConsumeBookingHoldUseCase(lockMock, repo, dummyUow, {
      createFromConsumedHold: vi.fn().mockResolvedValue({ appointmentId: 1 }),
    });

    const baseTime = new Date("2026-11-21T10:00:00.000Z");
    const hold = BookingHold.create({
      id: "hold-late-approval",
      slot,
      commercialSnapshot,
      payeeScope: "TENANT",
      payeeId: 1,
      collectionPolicy: policySnapshot,
      now: baseTime,
    });
    await repo.saveHold(hold);

    // Pago aprobado tarde (a los 12 minutos, TTL era de 10 min)
    const approvedAt = new Date(baseTime.getTime() + 12 * 60 * 1000);
    const now = new Date(baseTime.getTime() + 13 * 60 * 1000);

    const result = await consumeUseCase.execute({
      holdId: "hold-late-approval",
      approvedAt,
      now,
      commandId: "cmd-late-1",
      reasonCode: "WEBHOOK_LATE_APPROVED",
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toBe("APPROVED_AFTER_HOLD_EXPIRES");
      expect(result.reason).toContain("posterior al vencimiento del hold");
    }

    // El hold permanece intacto (no fue consumido)
    const saved = await repo.findHoldById("hold-late-approval");
    expect(saved?.status).toBe("HELD");
  });

  it("carrera concurrente entre Expiración y Consumo: solo uno gana vía CAS", async () => {
    const lockMock: BookingHoldSlotLockPort = {
      lockSlotForHold: vi.fn().mockResolvedValue(undefined),
    };
    const repo = new InMemoryBookingHoldRepository();
    const consumeUseCase = new ConsumeBookingHoldUseCase(lockMock, repo, dummyUow, {
      createFromConsumedHold: vi.fn().mockResolvedValue({ appointmentId: 1 }),
    });
    const expireUseCase = new ExpireBookingHoldUseCase(lockMock, repo, dummyUow);

    const baseTime = new Date("2026-11-21T10:00:00.000Z");
    const hold = BookingHold.create({
      id: "hold-compete",
      slot,
      commercialSnapshot,
      payeeScope: "TENANT",
      payeeId: 1,
      collectionPolicy: policySnapshot,
      now: baseTime,
    });
    await repo.saveHold(hold);

    // Simular que el reloj avanza a 26 minutos (vencida ventana de conciliación)
    const expirationNow = new Date(baseTime.getTime() + 26 * 60 * 1000);
    // Expirar el hold
    const expResult = await expireUseCase.execute({
      holdId: "hold-compete",
      now: expirationNow,
      commandId: "cmd-exp-race",
      reasonCode: "CRON_TIMEOUT",
    });
    expect(expResult.success).toBe(true);
    expect(expResult.status).toBe("EXPIRED");

    // Intento tardío de consumo post-expiración
    const consumeResult = await consumeUseCase.execute({
      holdId: "hold-compete",
      approvedAt: new Date(baseTime.getTime() + 5 * 60 * 1000), // aprobado a tiempo
      now: expirationNow,
      commandId: "cmd-consume-late",
      reasonCode: "WEBHOOK_DELAYED",
    });

    expect(consumeResult.success).toBe(false);
    if (!consumeResult.success) {
      expect(consumeResult.error).toBe("ALREADY_EXPIRED");
    }
  });

  it("CreateBookingHoldUseCase rechaza la creación con PayeeNotConfiguredError si no hay conexión aprobada", async () => {
    const lockMock: BookingHoldSlotLockPort = {
      lockSlotForHold: vi.fn().mockResolvedValue(undefined),
    };
    const catalogMock = {
      getBookableService: vi.fn().mockResolvedValue({
        id: 20,
        professionalProfileId: 10,
        affiliationId: 1,
        name: "Consulta General",
        description: "Consulta médica presencial",
        durationMin: 60,
        price: "750.00",
        currency: "MXN",
        specialtyId: 5,
      }),
    };
    const timeZoneMock = {
      getTimeZone: vi.fn().mockResolvedValue("America/Mexico_City"),
    };
    const validatorMock: BookingHoldSlotValidatorPort = {
      validateSlot: vi.fn().mockResolvedValue(undefined),
    };
    const repo = new InMemoryBookingHoldRepository();
    const payeeConfigMock = {
      resolvePayeeConnection: vi.fn().mockResolvedValue(null),
    };

    const useCase = new CreateBookingHoldUseCase(
      lockMock,
      catalogMock,
      timeZoneMock,
      validatorMock,
      repo,
      dummyUow,
      payeeConfigMock,
    );

    await expect(
      useCase.execute({
        professionalProfileId: 10,
        serviceId: 20,
        date: "2032-12-01",
        startMin: 600,
        tenantId: 1,
        idempotencyKey: "key-no-payee",
      }),
    ).rejects.toThrow(PayeeNotConfiguredError);
  });

  it("CreateBookingHoldUseCase maneja colisión concurrente P2002 devolviendo el hold si el fingerprint coincide y rechazando si difiere", async () => {
    const lockMock: BookingHoldSlotLockPort = {
      lockSlotForHold: vi.fn().mockResolvedValue(undefined),
    };
    const catalogMock = {
      getBookableService: vi.fn().mockResolvedValue({
        id: 20,
        professionalProfileId: 10,
        affiliationId: 1,
        name: "Consulta General",
        description: "Consulta médica presencial",
        durationMin: 60,
        price: "750.00",
        currency: "MXN",
        specialtyId: 5,
      }),
    };
    const timeZoneMock = {
      getTimeZone: vi.fn().mockResolvedValue("America/Mexico_City"),
    };
    const validatorMock: BookingHoldSlotValidatorPort = {
      validateSlot: vi.fn().mockResolvedValue(undefined),
    };

    const winningHold = BookingHold.create({
      id: "hold-winner",
      slot: {
        professionalProfileId: 10,
        serviceId: 20,
        civilDate: "2032-12-01",
        appointmentDate: new Date("2032-12-01T00:00:00.000Z"),
        startMin: 600,
        endMin: 660,
        timeZone: "America/Mexico_City",
        startsAt: new Date("2032-12-01T16:00:00.000Z"),
        endsAt: new Date("2032-12-01T17:00:00.000Z"),
      },
      commercialSnapshot,
      payeeScope: "TENANT",
      payeeId: 1,
      tenantId: 1,
      collectionPolicy: policySnapshot,
      idempotencyKey: "concurrent-key",
    });

    const p2002Error = Object.assign(new Error("Unique constraint failed"), { code: "P2002" });
    const repoMock: BookingHoldRepositoryPort = {
      saveHold: vi.fn().mockRejectedValue(p2002Error),
      findHoldById: vi.fn().mockResolvedValue(null),
      // Primera llamada (antes de saveHold) devuelve null simulando carrera; segunda (en catch) devuelve winningHold
      findHoldByIdempotencyKey: vi
        .fn()
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(winningHold)
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(winningHold),
      findActiveHoldForSlot: vi.fn().mockResolvedValue(null),
      updateHoldStatusWithCas: vi.fn().mockResolvedValue(true),
    };

    const useCase = new CreateBookingHoldUseCase(
      lockMock,
      catalogMock,
      timeZoneMock,
      validatorMock,
      repoMock,
      dummyUow,
    );

    const replay = await useCase.execute({
      professionalProfileId: 10,
      serviceId: 20,
      date: "2032-12-01",
      startMin: 600,
      tenantId: 1,
      idempotencyKey: "concurrent-key",
    });
    expect(replay.id).toBe("hold-winner");

    // Colisión con parámetros distintos debe rechazarse
    await expect(
      useCase.execute({
        professionalProfileId: 10,
        serviceId: 20,
        date: "2032-12-01",
        startMin: 720,
        tenantId: 1,
        idempotencyKey: "concurrent-key",
      }),
    ).rejects.toThrow(PaymentDomainError);
  });

  it("CreateBookingHoldUseCase resuelve PROFESSIONAL_COLLECTS y precedencia OFFERING vía resolveCollectionPolicy (D-PAY-13)", async () => {
    const lockMock: BookingHoldSlotLockPort = {
      lockSlotForHold: vi.fn().mockResolvedValue(undefined),
    };
    const catalogMock = {
      getBookableService: vi.fn().mockResolvedValue({
        id: 20,
        professionalProfileId: 10,
        affiliationId: 7,
        name: "Consulta Especializada",
        description: "Especialidad",
        durationMin: 60,
        price: "1200.00",
        currency: "MXN",
        specialtyId: 5,
      }),
    };
    const timeZoneMock = {
      getTimeZone: vi.fn().mockResolvedValue("America/Mexico_City"),
    };
    const validatorMock: BookingHoldSlotValidatorPort = {
      validateSlot: vi.fn().mockResolvedValue(undefined),
    };
    const repo = new InMemoryBookingHoldRepository();
    const payeeConfigMock = {
      resolvePayeeConnection: vi.fn(),
      resolveCollectionPolicy: vi.fn().mockResolvedValue({
        payeeScope: "PROFESSIONAL" as const,
        payeeId: 10,
        collectionPolicy: {
          policyType: "PROFESSIONAL_COLLECTS" as const,
          precedence: "OFFERING" as const,
          policyVersion: 3,
          collectionAccountId: "mp-prof-10",
          effectiveFrom: new Date("2026-01-01T00:00:00.000Z"),
        },
      }),
    };

    const useCase = new CreateBookingHoldUseCase(
      lockMock,
      catalogMock,
      timeZoneMock,
      validatorMock,
      repo,
      dummyUow,
      payeeConfigMock,
    );

    const hold = await useCase.execute({
      professionalProfileId: 10,
      serviceId: 20,
      date: "2032-12-01",
      startMin: 600,
      tenantId: 1,
      idempotencyKey: "prof-collects-key",
    });

    expect(hold.payeeScope).toBe("PROFESSIONAL");
    expect(hold.payeeId).toBe(10);
    expect(hold.collectionPolicy.policyType).toBe("PROFESSIONAL_COLLECTS");
    expect(hold.collectionPolicy.precedence).toBe("OFFERING");
    expect(hold.collectionPolicy.collectionAccountId).toBe("mp-prof-10");
  });

  it("MercadoPagoPaymentProviderAdapter aísla credenciales por environment/payee/secretVaultRef, verifica collector_id y cancela realmente en proveedor (D-PAY-8)", async () => {
    const {
      MercadoPagoPaymentProviderAdapter,
      EnvVaultPayeeSecretResolver,
    } = await import(
      "../../src/modules/payments/infrastructure/providers/mercado-pago-payment-provider.adapter"
    );

    const dbMock = {
      payeeConnection: {
        findMany: vi
          .fn()
          .mockResolvedValueOnce([
            {
              id: "conn-1",
              secretVaultRef: "vault-tenant-1",
              payeeScope: "TENANT",
              payeeId: 1,
              environment: "TEST",
            },
          ])
          .mockResolvedValueOnce([
            {
              id: "conn-1",
              secretVaultRef: "vault-tenant-1",
              payeeScope: "TENANT",
              payeeId: 1,
              environment: "TEST",
            },
          ])
          .mockResolvedValueOnce([
            { id: "conn-1", secretVaultRef: "vault-a" },
            { id: "conn-2", secretVaultRef: "vault-b" },
          ])
          .mockResolvedValueOnce([]),
      },
    } as any;

    const secretResolver = new EnvVaultPayeeSecretResolver({
      PAYEE_SECRET_VAULT_TENANT_1: "isolated-secret-tenant-1",
    } as NodeJS.ProcessEnv);

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 998877,
            status: "approved",
            transaction_amount: 750,
            currency_id: "MXN",
            date_approved: "2026-11-24T12:00:00.000Z",
            external_reference: "hold-1",
            collector_id: "verified-collector-999",
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: "pref-1" }), { status: 503 }));

    const adapter = new MercadoPagoPaymentProviderAdapter(
      dbMock,
      secretResolver,
      "https://api.mercadopago.com",
      "TEST",
    );
    const snap = await adapter.getPayment("998877", "merchant-ref-1", {
      payeeScope: "TENANT",
      payeeId: 1,
      environment: "TEST",
    });

    expect(dbMock.payeeConnection.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          environment: "TEST",
          payeeScope: "TENANT",
          payeeId: 1,
        }),
      }),
    );
    expect(fetchSpy).toHaveBeenCalledWith(
      "https://api.mercadopago.com/v1/payments/998877",
      expect.objectContaining({
        headers: { Authorization: "Bearer isolated-secret-tenant-1" },
      }),
    );
    expect(snap.merchantId).toBe("verified-collector-999");

    // cancelCheckout hace PUT real al proveedor y reporta OUTCOME_UNKNOWN si el proveedor devuelve 503
    const cancelRes = await adapter.cancelCheckout("pref-1", "merchant-ref-1", {
      payeeScope: "TENANT",
      payeeId: 1,
      environment: "TEST",
    });
    expect(cancelRes.status).toBe("OUTCOME_UNKNOWN");
    expect(fetchSpy).toHaveBeenLastCalledWith(
      "https://api.mercadopago.com/checkout/preferences/pref-1",
      expect.objectContaining({ method: "PUT" }),
    );

    // Falla cerrado si hay múltiples conexiones activas ambiguas
    await expect(adapter.getPayment("998877", "ambiguous-ref")).rejects.toThrow(/Ambigüedad/);

    // Falla si no existe conexión activa para el merchant/entorno
    await expect(
      adapter.getPayment("998877", "merchant-ref-1", { environment: "PRODUCTION" }),
    ).rejects.toThrow(/PayeeConnection ACTIVE/);

    fetchSpy.mockRestore();
  });

  it("MercadoPagoPaymentProviderAdapter crea Checkout Pro con URLs de servidor y trata respuestas ambiguas como OUTCOME_UNKNOWN", async () => {
    const { MercadoPagoPaymentProviderAdapter } = await import(
      "../../src/modules/payments/infrastructure/providers/mercado-pago-payment-provider.adapter"
    );
    const dbMock = {
      payeeConnection: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: "connection-test-1",
            secretVaultRef: "sandbox-secret",
            payeeScope: "TENANT",
            payeeId: 1,
            environment: "TEST",
          },
        ]),
      },
    } as any;
    const provider = new MercadoPagoPaymentProviderAdapter(
      dbMock,
      { resolveSecret: async () => "fake-sandbox-token" },
      "https://api.mercadopago.com",
      "TEST",
    );
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: "pref-sandbox-1",
            init_point: "https://www.mercadopago.com.mx/checkout/v1/redirect?pref_id=pref-sandbox-1",
          }),
          { status: 201 },
        ),
      )
      .mockResolvedValueOnce(new Response("unavailable", { status: 503 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: "pref-malicious",
            init_point: "https://checkout.attacker.example/collect",
          }),
          { status: 201 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: "pref-sandbox-https",
            init_point: "https://www.mercadopago.com.mx/checkout/v1/redirect?pref_id=pref-sandbox-https",
          }),
          { status: 201 },
        ),
      );
    const input = {
      intentId: "intent-1",
      attemptId: "attempt-1",
      amount: "750.00",
      currency: "MXN" as const,
      description: "Consulta General",
      merchantConnectionRef: "connection-test-1",
      externalReference: "attempt-ref-1",
      expiresAt: new Date("2026-11-25T18:10:00.000Z"),
      backUrls: {
        success: "http://localhost:5173/payments/checkout/return?result=success",
        pending: "http://localhost:5173/payments/checkout/return?result=pending",
        failure: "http://localhost:5173/payments/checkout/return?result=failure",
      },
      notificationUrl: "https://example.test/api/payments/webhooks/mercado-pago",
    };

    try {
      const created = await provider.createCheckout(input, "stable-key", {
        payeeScope: "TENANT",
        payeeId: 1,
        environment: "TEST",
      });
      expect(created.status).toBe("CREATED");
      if (created.status !== "CREATED") throw new Error("Expected created Checkout Pro session");
      expect(created.session.preferenceId).toBe("pref-sandbox-1");
      expect(fetchSpy).toHaveBeenNthCalledWith(
        1,
        "https://api.mercadopago.com/checkout/preferences",
        expect.objectContaining({
          method: "POST",
          headers: expect.objectContaining({
            Authorization: "Bearer fake-sandbox-token",
            "X-Idempotency-Key": "stable-key",
          }),
        }),
      );
      const requestBody = JSON.parse(String(fetchSpy.mock.calls[0][1]?.body));
      expect(requestBody.items[0]).toMatchObject({
        title: "Consulta General",
        quantity: 1,
        currency_id: "MXN",
      });
      expect(requestBody.back_urls).toEqual(input.backUrls);
      expect(requestBody.auto_return).toBeUndefined();
      expect(requestBody.notification_url).toBe(input.notificationUrl);

      const uncertain = await provider.createCheckout(input, "stable-key", {
        payeeScope: "TENANT",
        payeeId: 1,
        environment: "TEST",
      });
      expect(uncertain.status).toBe("OUTCOME_UNKNOWN");

      const invalidUrl = await provider.createCheckout(input, "stable-key", {
        payeeScope: "TENANT",
        payeeId: 1,
        environment: "TEST",
      });
      expect(invalidUrl.status).toBe("OUTCOME_UNKNOWN");

      const httpsCreated = await provider.createCheckout(
        {
          ...input,
          backUrls: {
            success: "https://app.example.test/payments/checkout/return?result=success",
            pending: "https://app.example.test/payments/checkout/return?result=pending",
            failure: "https://app.example.test/payments/checkout/return?result=failure",
          },
        },
        "stable-key-https",
        { payeeScope: "TENANT", payeeId: 1, environment: "TEST" },
      );
      expect(httpsCreated.status).toBe("CREATED");
      const httpsBody = JSON.parse(String(fetchSpy.mock.calls[3][1]?.body));
      expect(httpsBody.auto_return).toBe("approved");
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("ConsumeBookingHoldUseCase crea la cita atómicamente vía appointmentCreator y ejecuta onConsumed en la misma transacción", async () => {
    const lockMock: BookingHoldSlotLockPort = {
      lockSlotForHold: vi.fn().mockResolvedValue(undefined),
    };
    const repo = new InMemoryBookingHoldRepository();
    const baseTime = new Date("2026-11-21T10:00:00.000Z");
    const hold = BookingHold.create({
      id: "hold-atomic-consume",
      slot,
      commercialSnapshot,
      payeeScope: "TENANT",
      payeeId: 1,
      collectionPolicy: policySnapshot,
      now: baseTime,
    });
    await repo.saveHold(hold);

    const appointmentCreatorMock = {
      createFromConsumedHold: vi.fn().mockResolvedValue({ appointmentId: 777 }),
    };

    const consumeUseCase = new ConsumeBookingHoldUseCase(
      lockMock,
      repo,
      dummyUow,
      appointmentCreatorMock,
    );

    const okResult = await consumeUseCase.execute({
      holdId: "hold-atomic-consume",
      approvedAt: new Date(baseTime.getTime() + 2 * 60 * 1000),
      now: new Date(baseTime.getTime() + 5 * 60 * 1000),
      commandId: "cmd-atomic-ok",
      reasonCode: "TEST_ATOMIC_OK",
    });

    expect(okResult.success).toBe(true);
    if (okResult.success) {
      expect(okResult.appointmentId).toBe(777);
    }
    expect(appointmentCreatorMock.createFromConsumedHold).toHaveBeenCalledTimes(1);

    // Verificar también que PrismaBookingHoldAppointmentCreator crea GuestClient y copia el nombre del profesional desde el snapshot del hold
    const { PrismaBookingHoldAppointmentCreator } = await import(
      "../../src/modules/payments/infrastructure/prisma/prisma-booking-hold-appointment-creator"
    );
    const guestHold = BookingHold.create({
      id: "hold-guest-appt",
      slot,
      commercialSnapshot: {
        ...commercialSnapshot,
        professionalName: "Dra. Ana",
        professionalLastName: "López",
      },
      payeeScope: "TENANT",
      payeeId: 1,
      tenantId: 1,
      collectionPolicy: policySnapshot,
      guestIdentity: { name: "Paciente Invitado", email: "guest@example.com", phone: "5512345678" },
      now: baseTime,
    });
    const { createPrismaTransactionContext } = await import(
      "../../src/shared/database/prisma-transaction-context"
    );
    const txDbMock = {
      paymentIntent: { findUnique: vi.fn().mockResolvedValue(null), update: vi.fn() },
      guestClient: { create: vi.fn().mockResolvedValue({ id: 404 }) },
      appointment: { create: vi.fn().mockResolvedValue({ id: 909 }) },
      guestRetention: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({ id: 1 }),
        update: vi.fn(),
      },
    };
    const creator = new PrismaBookingHoldAppointmentCreator();
    const createdGuestAppt = await creator.createFromConsumedHold(
      guestHold,
      createPrismaTransactionContext(txDbMock as any),
    );
    expect(createdGuestAppt.appointmentId).toBe(909);
    expect(txDbMock.guestClient.create).toHaveBeenCalledWith({
      data: { name: "Paciente Invitado", email: "guest@example.com", phone: "5512345678" },
      select: { id: true },
    });
    expect(txDbMock.appointment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          guestId: 404,
          clientProfileId: null,
          professionalNameSnapshot: "Dra. Ana",
          professionalLastNameSnapshot: "López",
        }),
      }),
    );
    // Verificar que la elegibilidad de retención/anonimización fue registrada en la misma transacción
    expect(txDbMock.guestRetention.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        guestId: 404,
        status: "PENDING",
        eligibleAt: expect.any(Date),
      }),
    });

    // Segundo hold para verificar propagación de fallo en onConsumed
    const hold2 = BookingHold.create({
      id: "hold-atomic-fail",
      slot,
      commercialSnapshot,
      payeeScope: "TENANT",
      payeeId: 1,
      collectionPolicy: policySnapshot,
      now: baseTime,
    });
    await repo.saveHold(hold2);

    await expect(
      consumeUseCase.execute({
        holdId: "hold-atomic-fail",
        approvedAt: new Date(baseTime.getTime() + 2 * 60 * 1000),
        now: new Date(baseTime.getTime() + 5 * 60 * 1000),
        commandId: "cmd-atomic-fail",
        reasonCode: "TEST_ATOMIC",
        onConsumed: async () => {
          throw new Error("PAYMENT_ATTEMPT_UPDATE_FAILED");
        },
      }),
    ).rejects.toThrow("PAYMENT_ATTEMPT_UPDATE_FAILED");
  });

  it("limpia PII del hold al transicionar a estados terminales CONSUMED y EXPIRED", async () => {
    const repo = new InMemoryBookingHoldRepository();
    const baseTime = new Date("2026-11-21T10:00:00.000Z");

    const holdConsumed = BookingHold.create({
      id: "hold-pii-consumed",
      slot,
      commercialSnapshot,
      payeeScope: "TENANT",
      payeeId: 1,
      collectionPolicy: policySnapshot,
      guestIdentity: { name: "Invitado Uno", email: "invitado1@example.com", phone: "5511112222" },
      now: baseTime,
    });
    await repo.saveHold(holdConsumed);

    const holdExpired = BookingHold.create({
      id: "hold-pii-expired",
      slot,
      commercialSnapshot,
      payeeScope: "TENANT",
      payeeId: 1,
      collectionPolicy: policySnapshot,
      guestIdentity: { name: "Invitado Dos", email: "invitado2@example.com", phone: "5533334444" },
      now: baseTime,
    });
    await repo.saveHold(holdExpired);

    // Transición a CONSUMED
    await repo.updateHoldStatusWithCas({
      holdId: "hold-pii-consumed",
      expectedStatus: "HELD",
      expectedVersion: 1,
      newStatus: "CONSUMED",
      consumedAt: new Date(),
      commandId: "cmd-consumed-pii",
      reasonCode: "TEST_PII_CLEAR",
    });
    const afterConsumed = await repo.findHoldById("hold-pii-consumed");
    expect(afterConsumed?.status).toBe("CONSUMED");
    expect(afterConsumed?.guestIdentity).toBeNull();

    // Transición a EXPIRED
    await repo.updateHoldStatusWithCas({
      holdId: "hold-pii-expired",
      expectedStatus: "HELD",
      expectedVersion: 1,
      newStatus: "EXPIRED",
      releasedAt: new Date(),
      commandId: "cmd-expired-pii",
      reasonCode: "TEST_PII_CLEAR",
    });
    const afterExpired = await repo.findHoldById("hold-pii-expired");
    expect(afterExpired?.status).toBe("EXPIRED");
    expect(afterExpired?.guestIdentity).toBeNull();
  });

  describe("PrismaGuestRetentionRegistrar — Invariante P2 de fecha máxima", () => {
    it("crea el registro si no existe, conserva la fecha máxima si ya existe y no la adelanta", async () => {
      const { PrismaGuestRetentionRegistrar } = await import(
        "../../src/modules/payments/infrastructure/prisma/prisma-guest-retention-registrar"
      );
      const { createPrismaTransactionContext } = await import(
        "../../src/shared/database/prisma-transaction-context"
      );

      const registrar = new PrismaGuestRetentionRegistrar();

      // Caso 1: No existe registro previo -> se crea con eligibleAt (24 meses después)
      const endsAtInitial = new Date("2026-06-01T12:00:00.000Z");
      const dbMock1 = {
        guestRetention: {
          findUnique: vi.fn().mockResolvedValue(null),
          create: vi.fn().mockResolvedValue({ id: 1 }),
          update: vi.fn(),
        },
      };
      await registrar.registerEligibility(
        101,
        endsAtInitial,
        createPrismaTransactionContext(dbMock1 as any),
      );
      expect(dbMock1.guestRetention.create).toHaveBeenCalledWith({
        data: {
          guestId: 101,
          eligibleAt: new Date("2028-06-01T12:00:00.000Z"),
          status: "PENDING",
        },
      });
      expect(dbMock1.guestRetention.update).not.toHaveBeenCalled();

      // Caso 2: Ya existe con fecha posterior (2028-12-01) y llega cita anterior (2026-06-01 -> 2028-06-01)
      // NO debe adelantar ni sobrescribir la fecha
      const dbMock2 = {
        guestRetention: {
          findUnique: vi.fn().mockResolvedValue({
            eligibleAt: new Date("2028-12-01T12:00:00.000Z"),
          }),
          create: vi.fn(),
          update: vi.fn(),
        },
      };
      await registrar.registerEligibility(
        101,
        endsAtInitial,
        createPrismaTransactionContext(dbMock2 as any),
      );
      expect(dbMock2.guestRetention.create).not.toHaveBeenCalled();
      expect(dbMock2.guestRetention.update).not.toHaveBeenCalled();

      // Caso 3: Ya existe con fecha anterior (2028-01-01) y llega cita más reciente (2026-06-01 -> 2028-06-01)
      // SÍ debe actualizar a la fecha mayor
      const dbMock3 = {
        guestRetention: {
          findUnique: vi.fn().mockResolvedValue({
            eligibleAt: new Date("2028-01-01T12:00:00.000Z"),
          }),
          create: vi.fn(),
          update: vi.fn().mockResolvedValue({ id: 1 }),
        },
      };
      await registrar.registerEligibility(
        101,
        endsAtInitial,
        createPrismaTransactionContext(dbMock3 as any),
      );
      expect(dbMock3.guestRetention.create).not.toHaveBeenCalled();
      expect(dbMock3.guestRetention.update).toHaveBeenCalledWith({
        where: { guestId: 101 },
        data: {
          eligibleAt: new Date("2028-06-01T12:00:00.000Z"),
        },
      });
    });

    it("utiliza la instrucción SQL atómica ($executeRaw) con ON CONFLICT y GREATEST ante concurrencia", async () => {
      const { PrismaGuestRetentionRegistrar } = await import(
        "../../src/modules/payments/infrastructure/prisma/prisma-guest-retention-registrar"
      );
      const { createPrismaTransactionContext } = await import(
        "../../src/shared/database/prisma-transaction-context"
      );

      const registrar = new PrismaGuestRetentionRegistrar();
      const endsAt = new Date("2026-07-15T10:00:00.000Z");

      // Simular base de datos atómica que procesa escrituras concurrentes
      const executedQueries: string[] = [];
      const dbMock = {
        $executeRaw: vi.fn().mockImplementation(async (strings: TemplateStringsArray, ...values: any[]) => {
          const sql = strings.join("?");
          executedQueries.push(sql);
          return 1;
        }),
      };

      await registrar.registerEligibility(
        202,
        endsAt,
        createPrismaTransactionContext(dbMock as any),
      );

      expect(dbMock.$executeRaw).toHaveBeenCalledTimes(1);
      expect(executedQueries[0]).toContain('INSERT INTO "GuestRetention"');
      expect(executedQueries[0]).toContain('ON CONFLICT ("guestId")');
      expect(executedQueries[0]).toContain("GREATEST");
    });
  });
});
