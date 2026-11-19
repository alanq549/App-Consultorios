import { describe, expect, it, vi } from "vitest";
import { ProcessGuestRetentionBatchUseCase } from "@/modules/appointments/application/use-cases/retention/process-guest-retention-batch.use-case";
import {
  GuestRetentionClaim,
  GuestRetentionRepositoryPort,
} from "@/modules/appointments/application/ports/guest-retention-repository.port";
import {
  ActiveAppointmentPreventsAnonymizationError,
  ActiveHoldPreventsAnonymizationError,
} from "@/modules/appointments/domain/appointment-errors";

describe("Job Worker de Retención Guest (D0-12)", () => {
  it("anonimiza invitados elegibles que no tengan hold ni citas activas y renueva el lease", async () => {
    const anonymizeSpy = vi.fn().mockResolvedValue(undefined);
    const renewLeaseSpy = vi.fn().mockResolvedValue(true);
    const mockClaims: GuestRetentionClaim[] = [
      { id: 1, guestId: 10, leaseToken: "tok-1", leaseUntil: new Date(), attemptCount: 0 },
    ];

    const repo: Partial<GuestRetentionRepositoryPort> = {
      claimBatchForAnonymization: async () => mockClaims,
      renewLease: renewLeaseSpy,
      anonymizeGuestIfEligible: anonymizeSpy,
    };

    const useCase = new ProcessGuestRetentionBatchUseCase(
      repo as GuestRetentionRepositoryPort,
    );
    const result = await useCase.execute();

    expect(result.processedCount).toBe(1);
    expect(result.anonymizedCount).toBe(1);
    expect(renewLeaseSpy).toHaveBeenCalledWith(10, "tok-1", 5);
    expect(anonymizeSpy).toHaveBeenCalledWith(10, "tok-1");
  });

  it("omite la fila si la renovación del lease retorna false (lease vencido o competido)", async () => {
    const anonymizeSpy = vi.fn().mockResolvedValue(undefined);
    const renewLeaseSpy = vi.fn().mockResolvedValue(false); // No se pudo renovar
    const mockClaims: GuestRetentionClaim[] = [
      { id: 1, guestId: 10, leaseToken: "tok-expired", leaseUntil: new Date(), attemptCount: 0 },
    ];

    const repo: Partial<GuestRetentionRepositoryPort> = {
      claimBatchForAnonymization: async () => mockClaims,
      renewLease: renewLeaseSpy,
      anonymizeGuestIfEligible: anonymizeSpy,
    };

    const useCase = new ProcessGuestRetentionBatchUseCase(
      repo as GuestRetentionRepositoryPort,
    );
    const result = await useCase.execute();

    expect(result.processedCount).toBe(1);
    expect(result.anonymizedCount).toBe(0);
    expect(result.skippedCount).toBe(1);
    expect(anonymizeSpy).not.toHaveBeenCalled();
  });

  it("suspende la anonimización si el invitado tiene un legal hold activo", async () => {
    const recordFailureSpy = vi.fn().mockResolvedValue(undefined);
    const mockClaims: GuestRetentionClaim[] = [
      { id: 2, guestId: 20, leaseToken: "tok-2", leaseUntil: new Date(), attemptCount: 1 },
    ];

    const repo: Partial<GuestRetentionRepositoryPort> = {
      claimBatchForAnonymization: async () => mockClaims,
      renewLease: vi.fn().mockResolvedValue(true),
      anonymizeGuestIfEligible: vi.fn().mockRejectedValue(new ActiveHoldPreventsAnonymizationError()),
      recordFailure: recordFailureSpy,
    };

    const useCase = new ProcessGuestRetentionBatchUseCase(
      repo as GuestRetentionRepositoryPort,
    );
    const result = await useCase.execute();

    expect(result.anonymizedCount).toBe(0);
    expect(result.skippedCount).toBe(1);
    expect(recordFailureSpy).toHaveBeenCalledWith(
      20,
      "tok-2",
      "ACTIVE_LEGAL_HOLD_BLOCKED",
      expect.any(Date),
      2,
    );
  });

  it("marca el job como FAILED tras 10 intentos fallidos", async () => {
    const markFailedSpy = vi.fn().mockResolvedValue(undefined);
    const mockClaims: GuestRetentionClaim[] = [
      { id: 3, guestId: 30, leaseToken: "tok-3", leaseUntil: new Date(), attemptCount: 9 }, // Intento 10
    ];

    const repo: Partial<GuestRetentionRepositoryPort> = {
      claimBatchForAnonymization: async () => mockClaims,
      renewLease: vi.fn().mockResolvedValue(true),
      anonymizeGuestIfEligible: vi.fn().mockRejectedValue(new ActiveAppointmentPreventsAnonymizationError()),
      markFailed: markFailedSpy,
    };

    const useCase = new ProcessGuestRetentionBatchUseCase(
      repo as GuestRetentionRepositoryPort,
    );
    const result = await useCase.execute();

    expect(result.failedCount).toBe(1);
    expect(markFailedSpy).toHaveBeenCalledWith(
      30,
      "tok-3",
      "ACTIVE_OR_FUTURE_APPOINTMENT",
    );
  });
});
