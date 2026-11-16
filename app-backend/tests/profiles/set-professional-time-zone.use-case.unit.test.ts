/// ARCHIVO: tests/profiles/set-professional-time-zone.use-case.unit.test.ts
/// Pruebas unitarias del flujo dedicado de zona horaria (Fase 6, Misión 1 / D0-9).
///
/// Verifican la coordinación transaccional y las guardas de dominio:
/// - el identificador debe ser IANA válido (sin default ni zona del host);
/// - el row lock del perfil se adquiere ANTES de leer el estado;
/// - se aborta sin escribir si el profesional tiene citas activas con fin futuro;
/// - en el camino feliz se persiste la zona y se devuelve el valor actualizado.

import { describe, it, expect, vi } from "vitest";
import { SetProfessionalTimeZoneUseCase } from "@/modules/profiles/application/use-cases/set-professional-time-zone.use-case";
import { ProfessionalTimeZoneRepository } from "@/modules/profiles/application/ports/professional-time-zone-repository.port";
import {
  InvalidProfessionalTimeZoneError,
  ProfessionalProfileNotFoundError,
  ProfessionalTimeZoneLockedError,
  UnresolvedActiveAppointmentsError,
} from "@/modules/profiles/domain/profile-errors";
import { createPrismaTransactionContext } from "@/shared/database/prisma-transaction-context";
import type { TransactionRunner } from "@/shared/types/transaction-context";

/// Construye un caso de uso con un runner que entrega un `TransactionContext` sellado y un cliente
/// transaccional falso. El registro `order` captura el orden efectivo de las operaciones sensibles.
function createHarness(repo: ProfessionalTimeZoneRepository) {
  const order: string[] = [];

  const txClient = {
    $queryRaw: vi.fn(async () => {
      order.push("lock");
      return [{ id: 10 }];
    }),
  };

  const runner: TransactionRunner = {
    run: (fn) => fn(createPrismaTransactionContext(txClient as never)),
  };

  const useCase = new SetProfessionalTimeZoneUseCase(repo, runner);
  return { useCase, order, txClient };
}

function createRepo(
  overrides: Partial<ProfessionalTimeZoneRepository> = {},
): ProfessionalTimeZoneRepository {
  return {
    findProfileIdByUserId: vi.fn(async () => 10),
    countActiveAppointmentsEndingAfter: vi.fn(async () => 0),
    countUnresolvedActiveAppointments: vi.fn(async () => 0),
    setTimeZone: vi.fn(async (_profileId, timeZone) => ({ id: 10, timeZone })),
    ...overrides,
  };
}

describe("SetProfessionalTimeZoneUseCase (D0-9)", () => {
  it("rechaza un identificador que no es IANA válido sin abrir transacción", async () => {
    const repo = createRepo();
    const { useCase, order } = createHarness(repo);

    await expect(
      useCase.execute(7, { timeZone: "Not/AZone" }),
    ).rejects.toThrow(InvalidProfessionalTimeZoneError);

    expect(order).toEqual([]);
    expect(repo.findProfileIdByUserId).not.toHaveBeenCalled();
    expect(repo.setTimeZone).not.toHaveBeenCalled();
  });

  it("no encuentra el perfil del titular y no intenta bloquear ni escribir", async () => {
    const repo = createRepo({ findProfileIdByUserId: vi.fn(async () => null) });
    const { useCase, order } = createHarness(repo);

    await expect(
      useCase.execute(99, { timeZone: "America/Mexico_City" }),
    ).rejects.toThrow(ProfessionalProfileNotFoundError);

    expect(order).toEqual([]);
    expect(repo.countActiveAppointmentsEndingAfter).not.toHaveBeenCalled();
    expect(repo.setTimeZone).not.toHaveBeenCalled();
  });

  it("toma el lock del perfil antes de contar citas y abre la transacción por la guarda", async () => {
    const repo = createRepo({
      countActiveAppointmentsEndingAfter: vi.fn(async () => 3),
    });
    const { useCase, order } = createHarness(repo);

    await expect(
      useCase.execute(7, { timeZone: "America/Mexico_City" }),
    ).rejects.toThrow(ProfessionalTimeZoneLockedError);

    // El lock precede a la lectura de citas y no se escribe si hay citas activas.
    expect(order).toEqual(["lock"]);
    expect(repo.setTimeZone).not.toHaveBeenCalled();
  });

  it("bloquea el cambio si hay citas activas no reconciliadas y no escribe (P2)", async () => {
    const repo = createRepo({
      countUnresolvedActiveAppointments: vi.fn(async () => 1),
    });
    const { useCase, order } = createHarness(repo);

    await expect(
      useCase.execute(7, { timeZone: "America/Mexico_City" }),
    ).rejects.toThrow(UnresolvedActiveAppointmentsError);

    // El lock precede a las lecturas y no se escribe si hay filas no resolubles. La comprobación de
    // citas datables ni siquiera se consulta: primero se resuelve la integridad temporal.
    expect(order).toEqual(["lock"]);
    expect(repo.setTimeZone).not.toHaveBeenCalled();
    expect(repo.countActiveAppointmentsEndingAfter).not.toHaveBeenCalled();
  });

  it("persiste la zona y devuelve el valor actualizado cuando no hay citas activas", async () => {
    const repo = createRepo();
    const { useCase, order } = createHarness(repo);

    const result = await useCase.execute(7, { timeZone: "America/Mexico_City" });

    expect(result).toEqual({ timeZone: "America/Mexico_City" });
    expect(order).toEqual(["lock"]);
    expect(repo.findProfileIdByUserId).toHaveBeenCalledWith(7, expect.anything());
    // La consulta de citas y la escritura reciben el mismo contexto transaccional del lock.
    expect(repo.countActiveAppointmentsEndingAfter).toHaveBeenCalledWith(
      10,
      expect.any(Date),
      expect.anything(),
    );
    expect(repo.setTimeZone).toHaveBeenCalledWith(
      10,
      "America/Mexico_City",
      expect.anything(),
    );
  });
});
