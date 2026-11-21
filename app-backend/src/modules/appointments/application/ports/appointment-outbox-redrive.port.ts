export interface AppointmentOutboxRedriveCommand {
  actorRef: string;
  reasonCode: string;
  reasonText?: string;
}

export interface AppointmentOutboxRedrivePort {
  redriveDeadEvent(eventId: string, command: AppointmentOutboxRedriveCommand): Promise<void>;
  recordDeadEventDecision(
    eventId: string,
    action: "KEEP_DEAD" | "REQUEST_POLICY_CHANGE",
    command: AppointmentOutboxRedriveCommand,
  ): Promise<void>;
}

export interface AppointmentOutboxRedriveAuthorizationPort {
  authorize(actorUserId: number): Promise<{ actorRef: string }>;
}
