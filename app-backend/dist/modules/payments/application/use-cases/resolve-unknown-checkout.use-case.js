"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ResolveUnknownCheckoutUseCase = exports.UnknownCheckoutResolutionError = void 0;
class UnknownCheckoutResolutionError extends Error {
    constructor(code) {
        super(code);
        this.code = code;
    }
}
exports.UnknownCheckoutResolutionError = UnknownCheckoutResolutionError;
class ResolveUnknownCheckoutUseCase {
    constructor(slotLock, unitOfWork, repository, now = () => new Date()) {
        this.slotLock = slotLock;
        this.unitOfWork = unitOfWork;
        this.repository = repository;
        this.now = now;
    }
    async execute(input) {
        const evidence = input.evidence.trim();
        if (!input.attemptId ||
            !Number.isSafeInteger(input.actorUserId) ||
            evidence.length < 12 ||
            evidence.length > 1000) {
            throw new TypeError("INVALID_RESOLUTION_INPUT");
        }
        return this.unitOfWork.runInTransaction(async (tx) => {
            const attempt = await this.repository.findAttemptForResolution(input.attemptId, tx);
            if (!attempt)
                throw new UnknownCheckoutResolutionError("ATTEMPT_NOT_FOUND");
            const hold = attempt.hold;
            if (!hold)
                throw new UnknownCheckoutResolutionError("ATTEMPT_NOT_RESOLVABLE");
            await this.slotLock.lockSlotForHold(hold.professionalProfileId, hold.serviceId, tx);
            const current = await this.repository.findAttemptForResolution(attempt.id, tx);
            if (!current ||
                current.status !== "OUTCOME_UNKNOWN" ||
                current.providerPaymentId ||
                current.providerPreferenceId ||
                current.eligibilityStatus === "RESOLVED" ||
                !current.hold) {
                throw new UnknownCheckoutResolutionError("ATTEMPT_NOT_RESOLVABLE");
            }
            const retryAllowed = current.hold.status === "HELD" &&
                current.hold.heldExpiresAt.getTime() > this.now().getTime();
            const updated = await this.repository.markRejectedAndAudit({
                attemptId: attempt.id,
                intentId: attempt.paymentIntentId,
                actorUserId: input.actorUserId,
                evidence,
                retryAllowed,
            }, tx);
            if (!updated)
                throw new UnknownCheckoutResolutionError("CONCURRENT_CHANGE");
            return { attemptId: attempt.id, status: "REJECTED", retryAllowed };
        });
    }
}
exports.ResolveUnknownCheckoutUseCase = ResolveUnknownCheckoutUseCase;
