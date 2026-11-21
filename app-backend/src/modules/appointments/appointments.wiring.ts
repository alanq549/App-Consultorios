import { PrismaClientProfileLookup } from "./infrastructure/prisma/prisma-client-profile-lookup";
import { PrismaIdempotencyRepository } from "./infrastructure/prisma/prisma-idempotency-repository";
import { PrismaGuestRetentionRepository } from "./infrastructure/prisma/prisma-guest-retention-repository";
import { RedisDistributedRateLimiter } from "./infrastructure/rate-limiter/redis-distributed-rate-limiter";
import { PlatformRetentionAuthorization } from "./infrastructure/auth/platform-retention-authorization";
import { CreateGuestAppointmentUseCase } from "./application/use-cases/guest/create-guest-appointment.use-case";
import { CreateAppointmentUseCase } from "./application/use-cases/create-appointment.use-case";
import { ApplyGuestLegalHoldUseCase } from "./application/use-cases/retention/apply-guest-legal-hold.use-case";
import { ReleaseGuestLegalHoldUseCase } from "./application/use-cases/retention/release-guest-legal-hold.use-case";
import { RetryGuestRetentionJobUseCase } from "./application/use-cases/retention/retry-guest-retention-job.use-case";
import { ProcessGuestRetentionBatchUseCase } from "./application/use-cases/retention/process-guest-retention-batch.use-case";
import { AppointmentsController } from "./appointments.controller";
import { AppointmentService } from "./appointments.service";
import { PrismaAppointmentUnitOfWork } from "./infrastructure/prisma/prisma-appointment-unit-of-work";
import { PrismaReservationLock } from "./infrastructure/prisma/prisma-reservation-lock";
import { PrismaAppointmentOutbox } from "./infrastructure/prisma/prisma-appointment-outbox";
import { ConfirmAppointmentUseCase } from "./application/use-cases/lifecycle/confirm-appointment.use-case";
import { CancelAppointmentUseCase } from "./application/use-cases/lifecycle/cancel-appointment.use-case";
import { CompleteAppointmentUseCase } from "./application/use-cases/lifecycle/complete-appointment.use-case";
import { processAppointmentLifecycle } from "./appointment-lifecycle";
import { RedriveAppointmentOutboxUseCase } from "./application/use-cases/lifecycle/redrive-appointment-outbox.use-case";
import { PrismaOutboxRedriveAuthorization } from "./infrastructure/auth/prisma-outbox-redrive-authorization";
import { PrismaAppointmentOutboxDispatcher } from "./infrastructure/prisma/prisma-appointment-outbox-dispatcher";
import { PrismaOutboxNotificationConsumer } from "./infrastructure/prisma/prisma-outbox-notification-consumer";
import { RedisAppointmentEventPublisher } from "./infrastructure/redis/redis-appointment-event-publisher";
import { PrismaAppointmentReadRepository } from "./infrastructure/prisma/prisma-appointment-read-repository";
import { GetAppointmentHistoryUseCase } from "./application/use-cases/reads/get-appointment-history.use-case";
import { GetUpcomingAppointmentsUseCase } from "./application/use-cases/reads/get-upcoming-appointments.use-case";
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

  const appointmentUnitOfWork = new PrismaAppointmentUnitOfWork();
  const reservationLock = new PrismaReservationLock();
  const appointmentOutbox = new PrismaAppointmentOutbox();
  const appointmentReadRepository = new PrismaAppointmentReadRepository();
  const getAppointmentHistoryUseCase = new GetAppointmentHistoryUseCase(appointmentReadRepository);
  const getUpcomingAppointmentsUseCase = new GetUpcomingAppointmentsUseCase(appointmentReadRepository);
  const lifecycleCommands = {
    confirmByProfessional: (userId: number, appointmentId: number) =>
      AppointmentService.updateStatusByProfessional(userId, appointmentId, "CONFIRMED"),
    cancelByProfessional: (userId: number, appointmentId: number) =>
      AppointmentService.updateStatusByProfessional(userId, appointmentId, "CANCELLED"),
    cancelByClient: (userId: number, appointmentId: number) =>
      AppointmentService.cancelByClient(userId, appointmentId),
    processSystemTransitions: (now: Date) => processAppointmentLifecycle(now),
  };
  const confirmAppointmentUseCase = new ConfirmAppointmentUseCase(lifecycleCommands);
  const cancelAppointmentUseCase = new CancelAppointmentUseCase(lifecycleCommands);
  const completeAppointmentUseCase = new CompleteAppointmentUseCase(lifecycleCommands);
  const redriveDispatcher = new PrismaAppointmentOutboxDispatcher(
    options.redisClient
      ? new RedisAppointmentEventPublisher(options.redisClient)
      : { publish: async () => { throw new Error("Redis no está disponible para entregar eventos."); } },
    new PrismaOutboxNotificationConsumer(),
  );
  const redriveAppointmentOutboxUseCase = new RedriveAppointmentOutboxUseCase(
    redriveDispatcher,
    new PrismaOutboxRedriveAuthorization(),
  );
  const createAppointmentUseCase = new CreateAppointmentUseCase(
    clientProfileLookup,
    appointmentUnitOfWork,
    reservationLock,
    {
      book: ({ clientProfileId, tenantId, data, tx }) =>
        AppointmentService.createInTransaction(clientProfileId, data, tenantId, tx),
    },
    appointmentOutbox,
  );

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
    appointmentUnitOfWork,
    reservationLock,
    appointmentOutbox,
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
    createAppointmentUseCase,
    createGuestAppointmentUseCase,
    applyGuestLegalHoldUseCase,
    releaseGuestLegalHoldUseCase,
    retryGuestRetentionJobUseCase,
    confirmAppointmentUseCase,
    cancelAppointmentUseCase,
    redriveAppointmentOutboxUseCase,
    getAppointmentHistoryUseCase,
    getUpcomingAppointmentsUseCase,
  });

  return {
    clientProfileLookup,
    idempotencyRepo,
    guestRetentionRepo,
    rateLimiter,
    retentionAuth,
    appointmentUnitOfWork,
    reservationLock,
    appointmentOutbox,
    createAppointmentUseCase,
    createGuestAppointmentUseCase,
    applyGuestLegalHoldUseCase,
    releaseGuestLegalHoldUseCase,
    retryGuestRetentionJobUseCase,
    confirmAppointmentUseCase,
    cancelAppointmentUseCase,
    completeAppointmentUseCase,
    redriveAppointmentOutboxUseCase,
    appointmentReadRepository,
    getAppointmentHistoryUseCase,
    getUpcomingAppointmentsUseCase,
    processGuestRetentionBatchUseCase,
    processAppointmentOutboxBatch: async (batchSize = 50) => {
      if (!options.redisClient) throw new Error("Redis es obligatorio para publicar el outbox de citas.");
      const { processAppointmentOutboxBatch } = await import("./appointment-outbox-worker");
      return processAppointmentOutboxBatch(batchSize, undefined, options.redisClient);
    },
  };
}

