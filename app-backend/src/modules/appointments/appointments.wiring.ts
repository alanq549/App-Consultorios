import { PrismaClientProfileLookup } from "./infrastructure/prisma/prisma-client-profile-lookup";
import { PrismaIdempotencyRepository } from "./infrastructure/prisma/prisma-idempotency-repository";
import { PrismaGuestRetentionRepository } from "./infrastructure/prisma/prisma-guest-retention-repository";
import { RedisDistributedRateLimiter } from "./infrastructure/rate-limiter/redis-distributed-rate-limiter";
import { PlatformRetentionAuthorization } from "./infrastructure/auth/platform-retention-authorization";
import { CreateGuestAppointmentUseCase } from "./application/use-cases/guest/create-guest-appointment.use-case";
import { ApplyGuestLegalHoldUseCase } from "./application/use-cases/retention/apply-guest-legal-hold.use-case";
import { ReleaseGuestLegalHoldUseCase } from "./application/use-cases/retention/release-guest-legal-hold.use-case";
import { RetryGuestRetentionJobUseCase } from "./application/use-cases/retention/retry-guest-retention-job.use-case";
import { ProcessGuestRetentionBatchUseCase } from "./application/use-cases/retention/process-guest-retention-batch.use-case";
import { AppointmentsController } from "./appointments.controller";
import { AppointmentService } from "./appointments.service";
import { PrismaTransactionRunner } from "@/shared/database/prisma-transaction-context";
import type IORedis from "ioredis";

export interface AppointmentsCompositionRootOptions {
  redisClient?: IORedis | null;
  allowInMemoryFallback?: boolean;
}

export function createAppointmentsCompositionRoot(
  options: AppointmentsCompositionRootOptions = {},
) {
  const clientProfileLookup = new PrismaClientProfileLookup();
  const idempotencyRepo = new PrismaIdempotencyRepository();
  const guestRetentionRepo = new PrismaGuestRetentionRepository();
  const rateLimiter = new RedisDistributedRateLimiter({
    redisClient: options.redisClient,
    allowInMemoryFallback: options.allowInMemoryFallback,
  });
  const retentionAuth = new PlatformRetentionAuthorization();

  const createGuestAppointmentUseCase = new CreateGuestAppointmentUseCase(
    rateLimiter,
    idempotencyRepo,
    guestRetentionRepo,
    {
      book: async (tenantId, data, tx) => {
        return AppointmentService.createGuestBooking(
          data.professionalProfileId,
          data,
          tenantId,
          tx,
        );
      },
    },
    new PrismaTransactionRunner(),
  );

  const applyGuestLegalHoldUseCase = new ApplyGuestLegalHoldUseCase(
    guestRetentionRepo,
    retentionAuth,
  );
  const releaseGuestLegalHoldUseCase = new ReleaseGuestLegalHoldUseCase(
    guestRetentionRepo,
    retentionAuth,
  );
  const retryGuestRetentionJobUseCase = new RetryGuestRetentionJobUseCase(
    guestRetentionRepo,
    retentionAuth,
  );
  const processGuestRetentionBatchUseCase =
    new ProcessGuestRetentionBatchUseCase(guestRetentionRepo);

  AppointmentsController.injectDependencies({
    clientProfileLookup,
    createGuestAppointmentUseCase,
    applyGuestLegalHoldUseCase,
    releaseGuestLegalHoldUseCase,
    retryGuestRetentionJobUseCase,
  });

  return {
    clientProfileLookup,
    idempotencyRepo,
    guestRetentionRepo,
    rateLimiter,
    retentionAuth,
    createGuestAppointmentUseCase,
    applyGuestLegalHoldUseCase,
    releaseGuestLegalHoldUseCase,
    retryGuestRetentionJobUseCase,
    processGuestRetentionBatchUseCase,
  };
}

