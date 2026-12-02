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
import { PrismaAppointmentBookingAdapter, type AppointmentBookingAdapterDependencies } from "./infrastructure/prisma/prisma-appointment-booking-adapter";
import { PrismaAppointmentUnitOfWork } from "./infrastructure/prisma/prisma-appointment-unit-of-work";
import { PrismaReservationLock } from "./infrastructure/prisma/prisma-reservation-lock";
import { PrismaAppointmentOutbox } from "./infrastructure/prisma/prisma-appointment-outbox";
import { ConfirmAppointmentUseCase } from "./application/use-cases/lifecycle/confirm-appointment.use-case";
import { CancelAppointmentUseCase } from "./application/use-cases/lifecycle/cancel-appointment.use-case";
import { CompleteAppointmentUseCase } from "./application/use-cases/lifecycle/complete-appointment.use-case";
import { RedriveAppointmentOutboxUseCase } from "./application/use-cases/lifecycle/redrive-appointment-outbox.use-case";
import { PrismaOutboxRedriveAuthorization } from "./infrastructure/auth/prisma-outbox-redrive-authorization";
import { PrismaAppointmentOutboxDispatcher } from "./infrastructure/prisma/prisma-appointment-outbox-dispatcher";
import { PrismaOutboxNotificationConsumer } from "@/modules/notifications/infrastructure/appointments/prisma-outbox-notification-consumer";
import { RedisAppointmentEventPublisher } from "./infrastructure/redis/redis-appointment-event-publisher";
import { PrismaAppointmentReadRepository } from "./infrastructure/prisma/prisma-appointment-read-repository";
import { PrismaAppointmentLifecycleCommands } from "./infrastructure/prisma/prisma-appointment-lifecycle-commands";
import { PrismaAppointmentPaymentRepository } from "./infrastructure/prisma/prisma-appointment-payment-repository";
import { PrismaAppointmentReviewEligibility } from "./infrastructure/prisma/prisma-appointment-review-eligibility";
import { UpdateAppointmentPaymentUseCase } from "./application/use-cases/lifecycle/update-appointment-payment.use-case";
import { ReadAppointmentPaymentAuditUseCase } from "./application/use-cases/reads/read-appointment-payment-audit.use-case";
import { APPOINTMENT_PAYMENT_AUDIT_READ } from "./domain/appointment-lifecycle-policy";
import { GetAppointmentHistoryUseCase } from "./application/use-cases/reads/get-appointment-history.use-case";
import { GetUpcomingAppointmentsUseCase } from "./application/use-cases/reads/get-upcoming-appointments.use-case";
import type { AvailabilityQuery } from "@/modules/scheduling";
import type IORedis from "ioredis";

export interface AppointmentsCompositionRootOptions {
  redisClient?: IORedis | null;
  allowInMemoryFallback?: boolean;
  availabilityQuery?: AvailabilityQuery;
  bookingDependencies: AppointmentBookingAdapterDependencies;
}

export function createAppointmentsCompositionRoot(
  options: AppointmentsCompositionRootOptions,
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
  const bookingAdapter = new PrismaAppointmentBookingAdapter(options.bookingDependencies);
  const appointmentReadRepository = new PrismaAppointmentReadRepository();
  const appointmentPaymentRepository = new PrismaAppointmentPaymentRepository();
  const appointmentReviewEligibility = new PrismaAppointmentReviewEligibility();
  const getAppointmentHistoryUseCase = new GetAppointmentHistoryUseCase(appointmentReadRepository);
  const getUpcomingAppointmentsUseCase = new GetUpcomingAppointmentsUseCase(appointmentReadRepository);
  const updateAppointmentPaymentUseCase = new UpdateAppointmentPaymentUseCase(appointmentUnitOfWork, appointmentPaymentRepository);
  const paymentAuditCapabilityUserIds = (process.env[`${APPOINTMENT_PAYMENT_AUDIT_READ}_USER_IDS`] ?? "").split(",").map((id) => Number(id.trim())).filter((id) => Number.isSafeInteger(id) && id > 0);
  const readAppointmentPaymentAuditUseCase = new ReadAppointmentPaymentAuditUseCase(appointmentUnitOfWork, appointmentPaymentRepository, paymentAuditCapabilityUserIds);
  const lifecycleCommands = new PrismaAppointmentLifecycleCommands(appointmentUnitOfWork, appointmentOutbox);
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
        bookingAdapter.createInTransaction(clientProfileId, data, tenantId, tx),
    },
    appointmentOutbox,
  );

  const createGuestAppointmentUseCase = new CreateGuestAppointmentUseCase(
    rateLimiter,
    idempotencyRepo,
    guestRetentionRepo,
    {
      book: async (tenantId, data, tx) => {
        return bookingAdapter.createGuestInTransaction(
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
    availabilityQuery: options.availabilityQuery,
    updateAppointmentPaymentUseCase,
    readAppointmentPaymentAuditUseCase,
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
    bookingAdapter,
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
    appointmentPaymentRepository,
    appointmentReviewEligibility,
    getAppointmentHistoryUseCase,
    getUpcomingAppointmentsUseCase,
    updateAppointmentPaymentUseCase,
    readAppointmentPaymentAuditUseCase,
    processGuestRetentionBatchUseCase,
    processAppointmentOutboxBatch: async (batchSize = 50) => {
      if (!options.redisClient) throw new Error("Redis es obligatorio para publicar el outbox de citas.");
      const { processAppointmentOutboxBatch } = await import("./appointment-outbox-worker");
      return processAppointmentOutboxBatch(batchSize, undefined, options.redisClient);
    },
  };
}

