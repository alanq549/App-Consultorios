import { describe, expect, it } from "vitest";
import { PlatformRetentionAuthorization } from "@/modules/appointments/infrastructure/auth/platform-retention-authorization";
import { ApplyGuestLegalHoldUseCase } from "@/modules/appointments/application/use-cases/retention/apply-guest-legal-hold.use-case";
import { ReleaseGuestLegalHoldUseCase } from "@/modules/appointments/application/use-cases/retention/release-guest-legal-hold.use-case";
import { RetryGuestRetentionJobUseCase } from "@/modules/appointments/application/use-cases/retention/retry-guest-retention-job.use-case";
import { UnauthorizedRetentionActionError } from "@/modules/appointments/domain/appointment-errors";
import { GuestRetentionRepositoryPort } from "@/modules/appointments/application/ports/guest-retention-repository.port";

describe("Autorización de Retención y Legal Hold (D0-12)", () => {
  const authorizedHoldUserId = 100;
  const authorizedRetryUserId = 200;
  const genericAdminUserId = 999;

  const auth = new PlatformRetentionAuthorization({
    holdAllowedUserIds: [authorizedHoldUserId],
    retryAllowedUserIds: [authorizedRetryUserId],
  });

  const mockRetentionRepo: Partial<GuestRetentionRepositoryPort> = {
    addHoldEvent: async () => {},
    isHoldIdActive: async () => true,
    isHoldActiveForGuest: async () => true,
    addJobAudit: async () => {},
    reactivateFailed: async () => {},
    reactivateFailedTransactionally: async () => {},
    findByGuestId: async () =>
      ({
        id: 1,
        guestId: 1,
        eligibleAt: new Date(),
        status: "FAILED",
        leaseToken: null,
        leaseUntil: null,
        attemptCount: 10,
        nextAttemptAt: null,
        lastAttemptAt: new Date(),
        lastErrorCode: "MAX_ATTEMPTS",
        anonymizedAt: null,
      }) as any,
  };

  it("rechaza usuarios genéricos (incluso administradores) que carezcan de la capability explícita", async () => {
    expect(await auth.canHoldOrRelease(genericAdminUserId)).toBe(false);
    expect(await auth.canRetryRetention(genericAdminUserId)).toBe(false);

    const applyUseCase = new ApplyGuestLegalHoldUseCase(
      mockRetentionRepo as GuestRetentionRepositoryPort,
      auth,
    );
    await expect(
      applyUseCase.execute({
        actorUserId: genericAdminUserId,
        guestId: 1,
        reasonCode: "AUDIT_TEST",
      }),
    ).rejects.toThrow(UnauthorizedRetentionActionError);

    const releaseUseCase = new ReleaseGuestLegalHoldUseCase(
      mockRetentionRepo as GuestRetentionRepositoryPort,
      auth,
    );
    await expect(
      releaseUseCase.execute({
        actorUserId: genericAdminUserId,
        guestId: 1,
        holdId: "hold_1",
        reasonCode: "RELEASE_TEST",
      }),
    ).rejects.toThrow(UnauthorizedRetentionActionError);

    const retryUseCase = new RetryGuestRetentionJobUseCase(
      mockRetentionRepo as GuestRetentionRepositoryPort,
      auth,
    );
    await expect(
      retryUseCase.execute({
        actorUserId: genericAdminUserId,
        guestId: 1,
        reasonCode: "RETRY_TEST",
      }),
    ).rejects.toThrow(UnauthorizedRetentionActionError);
  });

  it("permite la ejecución a usuarios con capability concedida explícitamente", async () => {
    expect(await auth.canHoldOrRelease(authorizedHoldUserId)).toBe(true);
    expect(await auth.canRetryRetention(authorizedRetryUserId)).toBe(true);

    const applyUseCase = new ApplyGuestLegalHoldUseCase(
      mockRetentionRepo as GuestRetentionRepositoryPort,
      auth,
    );
    const result = await applyUseCase.execute({
      actorUserId: authorizedHoldUserId,
      guestId: 1,
      reasonCode: "LEGAL_DISPUTE",
    });
    expect(result.holdId).toBeDefined();

    const releaseUseCase = new ReleaseGuestLegalHoldUseCase(
      mockRetentionRepo as GuestRetentionRepositoryPort,
      auth,
    );
    await expect(
      releaseUseCase.execute({
        actorUserId: authorizedHoldUserId,
        guestId: 1,
        holdId: result.holdId,
        reasonCode: "DISPUTE_SETTLED",
      }),
    ).resolves.not.toThrow();

    const retryUseCase = new RetryGuestRetentionJobUseCase(
      mockRetentionRepo as GuestRetentionRepositoryPort,
      auth,
    );
    await expect(
      retryUseCase.execute({
        actorUserId: authorizedRetryUserId,
        guestId: 1,
        reasonCode: "ADMIN_RETRY_APPROVED",
      }),
    ).resolves.not.toThrow();
  });
});

