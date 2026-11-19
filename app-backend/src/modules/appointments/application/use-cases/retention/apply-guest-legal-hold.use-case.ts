import crypto from "crypto";
import { UnauthorizedRetentionActionError } from "@/modules/appointments/domain/appointment-errors";
import { GUEST_RETENTION_CAPABILITIES } from "@/modules/appointments/domain/guest-retention";
import { GuestRetentionRepositoryPort } from "@/modules/appointments/application/ports/guest-retention-repository.port";
import { RetentionAuthorizationPort } from "@/modules/appointments/application/ports/retention-authorization.port";

export interface ApplyGuestLegalHoldInput {
  actorUserId: number;
  guestId: number;
  reasonCode: string;
  reasonText?: string | null;
  holdId?: string;
}

export class ApplyGuestLegalHoldUseCase {
  constructor(
    private readonly retentionRepo: GuestRetentionRepositoryPort,
    private readonly authPort: RetentionAuthorizationPort,
  ) {}

  async execute(input: ApplyGuestLegalHoldInput): Promise<{ holdId: string }> {
    const authorized = await this.authPort.canHoldOrRelease(input.actorUserId);
    if (!authorized) {
      throw new UnauthorizedRetentionActionError(GUEST_RETENTION_CAPABILITIES.HOLD);
    }

    const holdId = input.holdId || `hold_${crypto.randomUUID()}`;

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
