import {
  InvalidRetentionJobStateError,
  UnauthorizedRetentionActionError,
} from "@/modules/appointments/domain/appointment-errors";
import { GUEST_RETENTION_CAPABILITIES } from "@/modules/appointments/domain/guest-retention";
import { GuestRetentionRepositoryPort } from "@/modules/appointments/application/ports/guest-retention-repository.port";
import { RetentionAuthorizationPort } from "@/modules/appointments/application/ports/retention-authorization.port";
import { AppError } from "@/shared/errors/AppError";

export interface RetryGuestRetentionJobInput {
  actorUserId: number;
  guestId: number;
  reasonCode: string;
  reasonText?: string | null;
}

export class RetryGuestRetentionJobUseCase {
  constructor(
    private readonly retentionRepo: GuestRetentionRepositoryPort,
    private readonly authPort: RetentionAuthorizationPort,
  ) {}

  async execute(input: RetryGuestRetentionJobInput): Promise<void> {
    const authorized = await this.authPort.canRetryRetention(input.actorUserId);
    if (!authorized) {
      throw new UnauthorizedRetentionActionError(GUEST_RETENTION_CAPABILITIES.RETRY);
    }

    const currentRecord = await this.retentionRepo.findByGuestId(input.guestId);
    if (!currentRecord) {
      throw new AppError("Registro de retención de invitado no encontrado", 404);
    }

    if (currentRecord.status !== "FAILED") {
      throw new InvalidRetentionJobStateError(currentRecord.status);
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
