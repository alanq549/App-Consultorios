"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.createAppointmentsCompositionRoot = createAppointmentsCompositionRoot;
const prisma_client_profile_lookup_1 = require("./infrastructure/prisma/prisma-client-profile-lookup");
const prisma_idempotency_repository_1 = require("./infrastructure/prisma/prisma-idempotency-repository");
const prisma_guest_retention_repository_1 = require("./infrastructure/prisma/prisma-guest-retention-repository");
const redis_distributed_rate_limiter_1 = require("./infrastructure/rate-limiter/redis-distributed-rate-limiter");
const platform_retention_authorization_1 = require("./infrastructure/auth/platform-retention-authorization");
const create_guest_appointment_use_case_1 = require("./application/use-cases/guest/create-guest-appointment.use-case");
const create_appointment_use_case_1 = require("./application/use-cases/create-appointment.use-case");
const apply_guest_legal_hold_use_case_1 = require("./application/use-cases/retention/apply-guest-legal-hold.use-case");
const release_guest_legal_hold_use_case_1 = require("./application/use-cases/retention/release-guest-legal-hold.use-case");
const retry_guest_retention_job_use_case_1 = require("./application/use-cases/retention/retry-guest-retention-job.use-case");
const process_guest_retention_batch_use_case_1 = require("./application/use-cases/retention/process-guest-retention-batch.use-case");
const appointments_controller_1 = require("./appointments.controller");
const prisma_appointment_booking_adapter_1 = require("./infrastructure/prisma/prisma-appointment-booking-adapter");
const prisma_appointment_unit_of_work_1 = require("./infrastructure/prisma/prisma-appointment-unit-of-work");
const prisma_reservation_lock_1 = require("./infrastructure/prisma/prisma-reservation-lock");
const prisma_appointment_outbox_1 = require("./infrastructure/prisma/prisma-appointment-outbox");
const confirm_appointment_use_case_1 = require("./application/use-cases/lifecycle/confirm-appointment.use-case");
const cancel_appointment_use_case_1 = require("./application/use-cases/lifecycle/cancel-appointment.use-case");
const complete_appointment_use_case_1 = require("./application/use-cases/lifecycle/complete-appointment.use-case");
const redrive_appointment_outbox_use_case_1 = require("./application/use-cases/lifecycle/redrive-appointment-outbox.use-case");
const prisma_outbox_redrive_authorization_1 = require("./infrastructure/auth/prisma-outbox-redrive-authorization");
const prisma_appointment_outbox_dispatcher_1 = require("./infrastructure/prisma/prisma-appointment-outbox-dispatcher");
const prisma_outbox_notification_consumer_1 = require("@/modules/notifications/infrastructure/appointments/prisma-outbox-notification-consumer");
const redis_appointment_event_publisher_1 = require("./infrastructure/redis/redis-appointment-event-publisher");
const prisma_appointment_read_repository_1 = require("./infrastructure/prisma/prisma-appointment-read-repository");
const prisma_appointment_lifecycle_commands_1 = require("./infrastructure/prisma/prisma-appointment-lifecycle-commands");
const prisma_appointment_payment_repository_1 = require("./infrastructure/prisma/prisma-appointment-payment-repository");
const prisma_appointment_review_eligibility_1 = require("./infrastructure/prisma/prisma-appointment-review-eligibility");
const update_appointment_payment_use_case_1 = require("./application/use-cases/lifecycle/update-appointment-payment.use-case");
const read_appointment_payment_audit_use_case_1 = require("./application/use-cases/reads/read-appointment-payment-audit.use-case");
const appointment_lifecycle_policy_1 = require("./domain/appointment-lifecycle-policy");
const get_appointment_history_use_case_1 = require("./application/use-cases/reads/get-appointment-history.use-case");
const get_upcoming_appointments_use_case_1 = require("./application/use-cases/reads/get-upcoming-appointments.use-case");
function createAppointmentsCompositionRoot(options) {
    const clientProfileLookup = new prisma_client_profile_lookup_1.PrismaClientProfileLookup();
    const idempotencyRepo = new prisma_idempotency_repository_1.PrismaIdempotencyRepository();
    const guestRetentionRepo = new prisma_guest_retention_repository_1.PrismaGuestRetentionRepository();
    const rateLimiter = new redis_distributed_rate_limiter_1.RedisDistributedRateLimiter({
        redisClient: options.redisClient,
        allowInMemoryFallback: options.allowInMemoryFallback,
    });
    const retentionAuth = new platform_retention_authorization_1.PlatformRetentionAuthorization();
    const appointmentUnitOfWork = new prisma_appointment_unit_of_work_1.PrismaAppointmentUnitOfWork();
    const reservationLock = new prisma_reservation_lock_1.PrismaReservationLock();
    const appointmentOutbox = new prisma_appointment_outbox_1.PrismaAppointmentOutbox();
    const bookingAdapter = new prisma_appointment_booking_adapter_1.PrismaAppointmentBookingAdapter(options.bookingDependencies);
    const appointmentReadRepository = new prisma_appointment_read_repository_1.PrismaAppointmentReadRepository();
    const appointmentPaymentRepository = new prisma_appointment_payment_repository_1.PrismaAppointmentPaymentRepository();
    const appointmentReviewEligibility = new prisma_appointment_review_eligibility_1.PrismaAppointmentReviewEligibility();
    const getAppointmentHistoryUseCase = new get_appointment_history_use_case_1.GetAppointmentHistoryUseCase(appointmentReadRepository);
    const getUpcomingAppointmentsUseCase = new get_upcoming_appointments_use_case_1.GetUpcomingAppointmentsUseCase(appointmentReadRepository);
    const updateAppointmentPaymentUseCase = new update_appointment_payment_use_case_1.UpdateAppointmentPaymentUseCase(appointmentUnitOfWork, appointmentPaymentRepository);
    const paymentAuditCapabilityUserIds = (process.env[`${appointment_lifecycle_policy_1.APPOINTMENT_PAYMENT_AUDIT_READ}_USER_IDS`] ?? "").split(",").map((id) => Number(id.trim())).filter((id) => Number.isSafeInteger(id) && id > 0);
    const readAppointmentPaymentAuditUseCase = new read_appointment_payment_audit_use_case_1.ReadAppointmentPaymentAuditUseCase(appointmentUnitOfWork, appointmentPaymentRepository, paymentAuditCapabilityUserIds);
    const lifecycleCommands = new prisma_appointment_lifecycle_commands_1.PrismaAppointmentLifecycleCommands(appointmentUnitOfWork, appointmentOutbox);
    const confirmAppointmentUseCase = new confirm_appointment_use_case_1.ConfirmAppointmentUseCase(lifecycleCommands);
    const cancelAppointmentUseCase = new cancel_appointment_use_case_1.CancelAppointmentUseCase(lifecycleCommands);
    const completeAppointmentUseCase = new complete_appointment_use_case_1.CompleteAppointmentUseCase(lifecycleCommands);
    const redriveDispatcher = new prisma_appointment_outbox_dispatcher_1.PrismaAppointmentOutboxDispatcher(options.redisClient
        ? new redis_appointment_event_publisher_1.RedisAppointmentEventPublisher(options.redisClient)
        : { publish: async () => { throw new Error("Redis no está disponible para entregar eventos."); } }, new prisma_outbox_notification_consumer_1.PrismaOutboxNotificationConsumer());
    const redriveAppointmentOutboxUseCase = new redrive_appointment_outbox_use_case_1.RedriveAppointmentOutboxUseCase(redriveDispatcher, new prisma_outbox_redrive_authorization_1.PrismaOutboxRedriveAuthorization());
    const createAppointmentUseCase = new create_appointment_use_case_1.CreateAppointmentUseCase(clientProfileLookup, appointmentUnitOfWork, reservationLock, {
        book: ({ clientProfileId, tenantId, data, tx }) => bookingAdapter.createInTransaction(clientProfileId, data, tenantId, tx),
    }, appointmentOutbox);
    const createGuestAppointmentUseCase = new create_guest_appointment_use_case_1.CreateGuestAppointmentUseCase(rateLimiter, idempotencyRepo, guestRetentionRepo, {
        book: async (tenantId, data, tx) => {
            return bookingAdapter.createGuestInTransaction(data.professionalProfileId, data, tenantId, tx);
        },
    }, appointmentUnitOfWork, reservationLock, appointmentOutbox);
    const applyGuestLegalHoldUseCase = new apply_guest_legal_hold_use_case_1.ApplyGuestLegalHoldUseCase(guestRetentionRepo, retentionAuth);
    const releaseGuestLegalHoldUseCase = new release_guest_legal_hold_use_case_1.ReleaseGuestLegalHoldUseCase(guestRetentionRepo, retentionAuth);
    const retryGuestRetentionJobUseCase = new retry_guest_retention_job_use_case_1.RetryGuestRetentionJobUseCase(guestRetentionRepo, retentionAuth);
    const processGuestRetentionBatchUseCase = new process_guest_retention_batch_use_case_1.ProcessGuestRetentionBatchUseCase(guestRetentionRepo);
    appointments_controller_1.AppointmentsController.injectDependencies({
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
            if (!options.redisClient)
                throw new Error("Redis es obligatorio para publicar el outbox de citas.");
            const { processAppointmentOutboxBatch } = await Promise.resolve().then(() => __importStar(require("./appointment-outbox-worker")));
            return processAppointmentOutboxBatch(batchSize, undefined, options.redisClient);
        },
    };
}
