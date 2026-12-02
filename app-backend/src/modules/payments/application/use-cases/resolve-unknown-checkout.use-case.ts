import type { BookingHoldSlotLockPort } from "../ports/booking-hold-slot-lock.port";
import type { PaymentUnitOfWorkPort } from "../ports/payment-unit-of-work.port";
import type { UnknownCheckoutResolutionRepositoryPort } from "../ports/unknown-checkout-resolution-repository.port";

export class UnknownCheckoutResolutionError extends Error {
  constructor(readonly code: "ATTEMPT_NOT_FOUND" | "ATTEMPT_NOT_RESOLVABLE" | "CONCURRENT_CHANGE") {
    super(code);
  }
}

export class ResolveUnknownCheckoutUseCase {
  constructor(
    private readonly slotLock: BookingHoldSlotLockPort,
    private readonly unitOfWork: PaymentUnitOfWorkPort,
    private readonly repository: UnknownCheckoutResolutionRepositoryPort,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute(input: { attemptId: string; actorUserId: number; evidence: string }) {
    const evidence = input.evidence.trim();
    if (
      !input.attemptId ||
      !Number.isSafeInteger(input.actorUserId) ||
      evidence.length < 12 ||
      evidence.length > 1000
    ) {
      throw new TypeError("INVALID_RESOLUTION_INPUT");
    }

    return this.unitOfWork.runInTransaction(async (tx) => {
      const attempt = await this.repository.findAttemptForResolution(input.attemptId, tx);
      if (!attempt) throw new UnknownCheckoutResolutionError("ATTEMPT_NOT_FOUND");
      const hold = attempt.hold;
      if (!hold) throw new UnknownCheckoutResolutionError("ATTEMPT_NOT_RESOLVABLE");

      await this.slotLock.lockSlotForHold(hold.professionalProfileId, hold.serviceId, tx);

      const current = await this.repository.findAttemptForResolution(attempt.id, tx);
      if (
        !current ||
        current.status !== "OUTCOME_UNKNOWN" ||
        current.providerPaymentId ||
        current.providerPreferenceId ||
        current.eligibilityStatus === "RESOLVED" ||
        !current.hold
      ) {
        throw new UnknownCheckoutResolutionError("ATTEMPT_NOT_RESOLVABLE");
      }

      const retryAllowed =
        current.hold.status === "HELD" &&
        current.hold.heldExpiresAt.getTime() > this.now().getTime();

      const updated = await this.repository.markRejectedAndAudit(
        {
          attemptId: attempt.id,
          intentId: attempt.paymentIntentId,
          actorUserId: input.actorUserId,
          evidence,
          retryAllowed,
        },
        tx,
      );
      if (!updated) throw new UnknownCheckoutResolutionError("CONCURRENT_CHANGE");

      return { attemptId: attempt.id, status: "REJECTED" as const, retryAllowed };
    });
  }
}
