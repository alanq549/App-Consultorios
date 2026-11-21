"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.RedriveAppointmentOutboxUseCase = void 0;
class RedriveAppointmentOutboxUseCase {
    constructor(outbox, authorization) {
        this.outbox = outbox;
        this.authorization = authorization;
    }
    async execute(input) {
        const actor = await this.authorization.authorize(input.actorUserId);
        await this.outbox.redriveDeadEvent(input.eventId, {
            actorRef: actor.actorRef,
            reasonCode: input.reasonCode,
            reasonText: input.reasonText,
        });
    }
    async recordDeadEventDecision(input) {
        const actor = await this.authorization.authorize(input.actorUserId);
        await this.outbox.recordDeadEventDecision(input.eventId, input.action, {
            actorRef: actor.actorRef,
            reasonCode: input.reasonCode,
            reasonText: input.reasonText,
        });
    }
}
exports.RedriveAppointmentOutboxUseCase = RedriveAppointmentOutboxUseCase;
