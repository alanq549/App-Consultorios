import {
  RetentionHoldNotFoundError,
  UnauthorizedRetentionActionError,
} from "@/modules/appointments/domain/appointment-errors";
import { GUEST_RETENTION_CAPABILITIES } from "@/modules/appointments/domain/guest-retention";
import { GuestRetentionRepositoryPort } from "@/modules/appointments/application/ports/guest-retention-repository.port";
import { RetentionAuthorizationPort } from "@/modules/appointments/application/ports/retention-authorization.port";

export interface ReleaseGuestLegalHoldInput {
  actorUserId: number;
  guestId: number;
  holdId: string;
  reasonCode: string;
  reasonText?: string | null;
}

export class ReleaseGuestLegalHoldUseCase {
  constructor(
    private readonly retentionRepo: GuestRetentionRepositoryPort,
    private readonly authPort: RetentionAuthorizationPort,
  ) {}

  async execute(input: ReleaseGuestLegalHoldInput): Promise<void> {
    const authorized = await this.authPort.canHoldOrRelease(input.actorUserId);
    if (!authorized) {
      throw new UnauthorizedRetentionActionError(GUEST_RETENTION_CAPABILITIES.HOLD);
    }

    const isActive = await this.retentionRepo.isHoldActiveForGuest(
      input.holdId,
      input.guestId,
    );
    if (!isActive) {
      throw new RetentionHoldNotFoundError();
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
