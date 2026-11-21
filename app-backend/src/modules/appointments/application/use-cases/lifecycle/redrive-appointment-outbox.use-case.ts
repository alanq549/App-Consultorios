import type {
  AppointmentOutboxRedriveAuthorizationPort,
  AppointmentOutboxRedrivePort,
} from "../../ports/appointment-outbox-redrive.port";

export class RedriveAppointmentOutboxUseCase {
  constructor(
    private readonly outbox: AppointmentOutboxRedrivePort,
    private readonly authorization: AppointmentOutboxRedriveAuthorizationPort,
  ) {}

  async execute(input: {
    actorUserId: number;
    eventId: string;
    reasonCode: string;
    reasonText?: string;
  }): Promise<void> {
    const actor = await this.authorization.authorize(input.actorUserId);
    await this.outbox.redriveDeadEvent(input.eventId, {
      actorRef: actor.actorRef,
      reasonCode: input.reasonCode,
      reasonText: input.reasonText,
    });
  }

  async recordDeadEventDecision(input: {
    actorUserId: number;
    eventId: string;
    action: "KEEP_DEAD" | "REQUEST_POLICY_CHANGE";
    reasonCode: string;
    reasonText?: string;
  }): Promise<void> {
    const actor = await this.authorization.authorize(input.actorUserId);
    await this.outbox.recordDeadEventDecision(input.eventId, input.action, {
      actorRef: actor.actorRef,
      reasonCode: input.reasonCode,
      reasonText: input.reasonText,
    });
  }
}
