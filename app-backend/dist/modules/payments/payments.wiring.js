"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createPaymentsCompositionRoot = createPaymentsCompositionRoot;
const express_1 = require("express");
const prisma_1 = __importDefault(require("../../src/shared/database/prisma"));
const prisma_booking_hold_repository_1 = require("./infrastructure/prisma/prisma-booking-hold-repository");
const prisma_booking_hold_slot_lock_1 = require("./infrastructure/prisma/prisma-booking-hold-slot-lock");
const prisma_booking_hold_slot_validator_1 = require("./infrastructure/prisma/prisma-booking-hold-slot-validator");
const prisma_payment_unit_of_work_1 = require("./infrastructure/prisma/prisma-payment-unit-of-work");
const prisma_professional_time_zone_reader_1 = require("./infrastructure/prisma/prisma-professional-time-zone-reader");
const prisma_payee_payment_configuration_1 = require("./infrastructure/prisma/prisma-payee-payment-configuration");
const prisma_booking_hold_appointment_creator_1 = require("./infrastructure/prisma/prisma-booking-hold-appointment-creator");
const prisma_guest_retention_registrar_1 = require("./infrastructure/prisma/prisma-guest-retention-registrar");
const mercado_pago_payment_provider_adapter_1 = require("./infrastructure/providers/mercado-pago-payment-provider.adapter");
const catalog_reader_adapter_1 = require("./infrastructure/catalog/catalog-reader-adapter");
const create_booking_hold_use_case_1 = require("./application/use-cases/create-booking-hold.use-case");
const expire_booking_hold_use_case_1 = require("./application/use-cases/expire-booking-hold.use-case");
const consume_booking_hold_use_case_1 = require("./application/use-cases/consume-booking-hold.use-case");
const create_booking_hold_checkout_use_case_1 = require("./application/use-cases/create-booking-hold-checkout.use-case");
const booking_hold_controller_1 = require("./http/booking-hold.controller");
const prisma_payment_checkout_repository_1 = require("./infrastructure/prisma/prisma-payment-checkout-repository");
const guest_hold_token_1 = require("./http/guest-hold-token");
const booking_hold_routes_1 = require("./http/booking-hold.routes");
const mercado_pago_webhook_controller_1 = require("./http/mercado-pago-webhook.controller");
const prisma_mercado_pago_webhook_processor_1 = require("./infrastructure/prisma/prisma-mercado-pago-webhook-processor");
const resolve_unknown_checkout_use_case_1 = require("./application/use-cases/resolve-unknown-checkout.use-case");
const prisma_unknown_checkout_resolution_repository_1 = require("./infrastructure/prisma/prisma-unknown-checkout-resolution-repository");
const unknown_checkout_resolution_controller_1 = require("./http/unknown-checkout-resolution.controller");
const auth_middleware_1 = require("../../src/middlewares/auth.middleware");
function createPaymentsCompositionRoot(options) {
    (0, guest_hold_token_1.validateGuestHoldTokenConfiguration)();
    const client = options?.client ?? prisma_1.default;
    const holdRepository = new prisma_booking_hold_repository_1.PrismaBookingHoldRepository();
    const slotLock = new prisma_booking_hold_slot_lock_1.PrismaBookingHoldSlotLock();
    const slotValidator = new prisma_booking_hold_slot_validator_1.PrismaBookingHoldSlotValidator();
    const unitOfWork = new prisma_payment_unit_of_work_1.PrismaPaymentUnitOfWork(client);
    const timeZoneReader = new prisma_professional_time_zone_reader_1.PrismaProfessionalTimeZoneReader();
    const payeePaymentConfig = new prisma_payee_payment_configuration_1.PrismaPayeePaymentConfiguration();
    const paymentProvider = options?.paymentProvider ?? new mercado_pago_payment_provider_adapter_1.MercadoPagoPaymentProviderAdapter();
    const paymentCheckoutRepository = new prisma_payment_checkout_repository_1.PrismaPaymentCheckoutRepository();
    const catalogReader = options?.catalogReader
        ? "getBookableService" in options.catalogReader && options.catalogReader instanceof catalog_reader_adapter_1.CatalogReaderAdapter
            ? options.catalogReader
            : new catalog_reader_adapter_1.CatalogReaderAdapter(options.catalogReader)
        : {
            async getBookableService() {
                return null;
            },
        };
    const createBookingHoldUseCase = new create_booking_hold_use_case_1.CreateBookingHoldUseCase(slotLock, catalogReader, timeZoneReader, slotValidator, holdRepository, unitOfWork, payeePaymentConfig);
    const expireBookingHoldUseCase = new expire_booking_hold_use_case_1.ExpireBookingHoldUseCase(slotLock, holdRepository, unitOfWork);
    const guestRetentionRegistrar = new prisma_guest_retention_registrar_1.PrismaGuestRetentionRegistrar();
    const appointmentCreator = new prisma_booking_hold_appointment_creator_1.PrismaBookingHoldAppointmentCreator(guestRetentionRegistrar);
    const consumeBookingHoldUseCase = new consume_booking_hold_use_case_1.ConsumeBookingHoldUseCase(slotLock, holdRepository, unitOfWork, appointmentCreator);
    const createBookingHoldCheckoutUseCase = new create_booking_hold_checkout_use_case_1.CreateBookingHoldCheckoutUseCase(holdRepository, slotLock, paymentCheckoutRepository, payeePaymentConfig, paymentProvider, unitOfWork);
    const webhookProcessor = new prisma_mercado_pago_webhook_processor_1.PrismaMercadoPagoWebhookProcessor(paymentProvider, consumeBookingHoldUseCase, client, slotLock);
    const webhookController = new mercado_pago_webhook_controller_1.MercadoPagoWebhookController(webhookProcessor);
    const unknownCheckoutResolutionRepository = new prisma_unknown_checkout_resolution_repository_1.PrismaUnknownCheckoutResolutionRepository();
    const resolveUnknownCheckoutUseCase = new resolve_unknown_checkout_use_case_1.ResolveUnknownCheckoutUseCase(slotLock, unitOfWork, unknownCheckoutResolutionRepository);
    const unknownCheckoutResolutionController = new unknown_checkout_resolution_controller_1.UnknownCheckoutResolutionController(resolveUnknownCheckoutUseCase);
    const bookingHoldController = new booking_hold_controller_1.BookingHoldController(createBookingHoldUseCase, holdRepository, createBookingHoldCheckoutUseCase, paymentCheckoutRepository);
    const bookingHoldRouter = (0, booking_hold_routes_1.createBookingHoldRouter)(bookingHoldController);
    const paymentsRouter = (0, express_1.Router)();
    paymentsRouter.use(bookingHoldRouter);
    paymentsRouter.post("/admin/attempts/:attemptId/resolve-unknown", auth_middleware_1.authMiddleware, (0, auth_middleware_1.authorizeRole)("ADMIN"), unknownCheckoutResolutionController.handle);
    paymentsRouter.post("/webhooks/mercado-pago/:connectionId/:connectionSignature", webhookController.handle);
    return {
        holdRepository,
        slotLock,
        slotValidator,
        unitOfWork,
        timeZoneReader,
        payeePaymentConfig,
        paymentProvider,
        paymentCheckoutRepository,
        createBookingHoldUseCase,
        expireBookingHoldUseCase,
        consumeBookingHoldUseCase,
        createBookingHoldCheckoutUseCase,
        bookingHoldController,
        bookingHoldRouter,
        webhookProcessor,
        webhookController,
        resolveUnknownCheckoutUseCase,
        unknownCheckoutResolutionController,
        paymentsRouter,
    };
}
