"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.RetryGuestRetentionJobUseCase = void 0;
const appointment_errors_1 = require("@/modules/appointments/domain/appointment-errors");
const guest_retention_1 = require("@/modules/appointments/domain/guest-retention");
const AppError_1 = require("../../../../../src/shared/errors/AppError");
class RetryGuestRetentionJobUseCase {
    constructor(retentionRepo, authPort) {
        this.retentionRepo = retentionRepo;
        this.authPort = authPort;
    }
    async execute(input) {
        const authorized = await this.authPort.canRetryRetention(input.actorUserId);
        if (!authorized) {
            throw new appointment_errors_1.UnauthorizedRetentionActionError(guest_retention_1.GUEST_RETENTION_CAPABILITIES.RETRY);
        }
        const currentRecord = await this.retentionRepo.findByGuestId(input.guestId);
        if (!currentRecord) {
            throw new AppError_1.AppError("Registro de retención de invitado no encontrado", 404);
        }
        if (currentRecord.status !== "FAILED") {
            throw new appointment_errors_1.InvalidRetentionJobStateError(currentRecord.status);
        }
        const previousAttempts = currentRecord.attemptCount;
        await this.retentionRepo.reactivateFailedTransactionally(input.guestId, {
            guestId: input.guestId,
            action: "RETRY",
            actorRef: `user:${input.actorUserId}`,
            reasonCode: input.reasonCode,
            reasonText: input.reasonText ?? null,
            occurredAt: new Date(),
            previousAttemptCount: previousAttempts,
        });
    }
}
exports.RetryGuestRetentionJobUseCase = RetryGuestRetentionJobUseCase;
