"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ReleaseGuestLegalHoldUseCase = void 0;
const appointment_errors_1 = require("@/modules/appointments/domain/appointment-errors");
const guest_retention_1 = require("@/modules/appointments/domain/guest-retention");
class ReleaseGuestLegalHoldUseCase {
    constructor(retentionRepo, authPort) {
        this.retentionRepo = retentionRepo;
        this.authPort = authPort;
    }
    async execute(input) {
        const authorized = await this.authPort.canHoldOrRelease(input.actorUserId);
        if (!authorized) {
            throw new appointment_errors_1.UnauthorizedRetentionActionError(guest_retention_1.GUEST_RETENTION_CAPABILITIES.HOLD);
        }
        const isActive = await this.retentionRepo.isHoldActiveForGuest(input.holdId, input.guestId);
        if (!isActive) {
            throw new appointment_errors_1.RetentionHoldNotFoundError();
        }
        await this.retentionRepo.addHoldEvent({
            holdId: input.holdId,
            guestId: input.guestId,
            action: "RELEASE",
            actorRef: `user:${input.actorUserId}`,
            reasonCode: input.reasonCode,
            reasonText: input.reasonText ?? null,
            occurredAt: new Date(),
        });
    }
}
exports.ReleaseGuestLegalHoldUseCase = ReleaseGuestLegalHoldUseCase;
