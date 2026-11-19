import crypto from "crypto";
import {
  calculateRetentionBackoff,
  MAX_RETENTION_JOB_ATTEMPTS,
} from "@/modules/appointments/domain/guest-retention";
import { GuestRetentionRepositoryPort } from "@/modules/appointments/application/ports/guest-retention-repository.port";
import {
  ActiveAppointmentPreventsAnonymizationError,
  ActiveHoldPreventsAnonymizationError,
  IncompleteTemporalityPreventsAnonymizationError,
} from "@/modules/appointments/domain/appointment-errors";

export interface ProcessBatchOptions {
  batchSize?: number;
  leaseDurationMinutes?: number;
}

export interface ProcessBatchResult {
  processedCount: number;
  anonymizedCount: number;
  failedCount: number;
  skippedCount: number;
}

export class ProcessGuestRetentionBatchUseCase {
  constructor(private readonly retentionRepo: GuestRetentionRepositoryPort) {}

  async execute(options: ProcessBatchOptions = {}): Promise<ProcessBatchResult> {
    // Tamaño de lote seguro por defecto para garantizar procesamiento holgado dentro del lease
    const batchSize = options.batchSize ?? 25;
    const leaseDurationMinutes = options.leaseDurationMinutes ?? 5;
    const leaseToken = crypto.randomUUID();

    const claims = await this.retentionRepo.claimBatchForAnonymization(
      batchSize,
      leaseDurationMinutes,
      leaseToken,
    );

    let anonymizedCount = 0;
    let failedCount = 0;
    let skippedCount = 0;

    for (const claim of claims) {
      // D0-12: Renovar el lease antes de procesar cada elemento para evitar que
      // la acumulación de latencia en el lote venza el lease antes de llegar a la fila
      const leaseValid = await this.retentionRepo.renewLease(
        claim.guestId,
        claim.leaseToken,
        leaseDurationMinutes,
      );

      if (!leaseValid) {
        skippedCount++;
        continue;
      }

      try {
        // Ejecución transaccional atómica bajo row-level lock FOR UPDATE
        await this.retentionRepo.anonymizeGuestIfEligible(claim.guestId, claim.leaseToken);
        anonymizedCount++;
      } catch (err) {
        let errorCode = "UNKNOWN_ERROR";
        let isHoldBlocked = false;

        if (err instanceof ActiveHoldPreventsAnonymizationError) {
          errorCode = "ACTIVE_LEGAL_HOLD_BLOCKED";
          isHoldBlocked = true;
        } else if (err instanceof IncompleteTemporalityPreventsAnonymizationError) {
          errorCode = "INCOMPLETE_TEMPORALITY";
        } else if (err instanceof ActiveAppointmentPreventsAnonymizationError) {
          errorCode = "ACTIVE_OR_FUTURE_APPOINTMENT";
        } else if (err instanceof Error && err.message === "LEASE_EXPIRED_OR_INVALID") {
          skippedCount++;
          continue;
        } else if (err instanceof Error && err.message === "NOT_YET_ELIGIBLE") {
          skippedCount++;
          continue;
        } else if (err instanceof Error) {
          errorCode = err.name || "UNEXPECTED_ERROR";
        }

        const nextAttempt = claim.attemptCount + 1;
        if (nextAttempt >= MAX_RETENTION_JOB_ATTEMPTS) {
          await this.retentionRepo.markFailed(claim.guestId, claim.leaseToken, errorCode);
          failedCount++;
        } else {
          const nextAttemptAt = calculateRetentionBackoff(nextAttempt);
          await this.retentionRepo.recordFailure(
            claim.guestId,
            claim.leaseToken,
            errorCode,
            nextAttemptAt,
            nextAttempt,
          );
          if (isHoldBlocked) {
            skippedCount++;
          } else {
            failedCount++;
          }
        }
      }
    }

    return {
      processedCount: claims.length,
      anonymizedCount,
      failedCount,
      skippedCount,
    };
  }
}
