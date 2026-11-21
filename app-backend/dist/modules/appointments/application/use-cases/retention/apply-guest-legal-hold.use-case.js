"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ApplyGuestLegalHoldUseCase = void 0;
const crypto_1 = __importDefault(require("crypto"));
const appointment_errors_1 = require("@/modules/appointments/domain/appointment-errors");
const guest_retention_1 = require("@/modules/appointments/domain/guest-retention");
class ApplyGuestLegalHoldUseCase {
    constructor(retentionRepo, authPort) {
        this.retentionRepo = retentionRepo;
        this.authPort = authPort;
    }
    async execute(input) {
        const authorized = await this.authPort.canHoldOrRelease(input.actorUserId);
        if (!authorized) {
            throw new appointment_errors_1.UnauthorizedRetentionActionError(guest_retention_1.GUEST_RETENTION_CAPABILITIES.HOLD);
        }
        const holdId = input.holdId || `hold_${crypto_1.default.randomUUID()}`;
        await this.retentionRepo.addHoldEvent({
            holdId,
            guestId: input.guestId,
            action: "HOLD",
            actorRef: `user:${input.actorUserId}`,
            reasonCode: input.reasonCode,
            reasonText: input.reasonText ?? null,
            occurredAt: new Date(),
        });
        return { holdId };
    }
}
exports.ApplyGuestLegalHoldUseCase = ApplyGuestLegalHoldUseCase;
