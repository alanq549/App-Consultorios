import { Router } from "express";
import prisma from "@/shared/database/prisma";
import type { PrismaClient } from "@prisma/client";
import type { CatalogReader } from "@/modules/catalog";
import { PrismaBookingHoldRepository } from "./infrastructure/prisma/prisma-booking-hold-repository";
import { PrismaBookingHoldSlotLock } from "./infrastructure/prisma/prisma-booking-hold-slot-lock";
import { PrismaBookingHoldSlotValidator } from "./infrastructure/prisma/prisma-booking-hold-slot-validator";
import { PrismaPaymentUnitOfWork } from "./infrastructure/prisma/prisma-payment-unit-of-work";
import { PrismaProfessionalTimeZoneReader } from "./infrastructure/prisma/prisma-professional-time-zone-reader";
import { PrismaPayeePaymentConfiguration } from "./infrastructure/prisma/prisma-payee-payment-configuration";
import { PrismaBookingHoldAppointmentCreator } from "./infrastructure/prisma/prisma-booking-hold-appointment-creator";
import { PrismaGuestRetentionRegistrar } from "./infrastructure/prisma/prisma-guest-retention-registrar";
import { MercadoPagoPaymentProviderAdapter } from "./infrastructure/providers/mercado-pago-payment-provider.adapter";
import { CatalogReaderAdapter } from "./infrastructure/catalog/catalog-reader-adapter";
import { CreateBookingHoldUseCase } from "./application/use-cases/create-booking-hold.use-case";
import { ExpireBookingHoldUseCase } from "./application/use-cases/expire-booking-hold.use-case";
import { ConsumeBookingHoldUseCase } from "./application/use-cases/consume-booking-hold.use-case";
import { CreateBookingHoldCheckoutUseCase } from "./application/use-cases/create-booking-hold-checkout.use-case";
import { BookingHoldController } from "./http/booking-hold.controller";
import { PrismaPaymentCheckoutRepository } from "./infrastructure/prisma/prisma-payment-checkout-repository";
import { validateGuestHoldTokenConfiguration } from "./http/guest-hold-token";
import { createBookingHoldRouter } from "./http/booking-hold.routes";
import { MercadoPagoWebhookController } from "./http/mercado-pago-webhook.controller";
import { PrismaMercadoPagoWebhookProcessor } from "./infrastructure/prisma/prisma-mercado-pago-webhook-processor";
import type { CatalogReaderPort } from "./application/ports/catalog-reader.port";
import type { PaymentProviderPort } from "./application/ports/payment-provider.port";
import { ResolveUnknownCheckoutUseCase } from "./application/use-cases/resolve-unknown-checkout.use-case";
import { PrismaUnknownCheckoutResolutionRepository } from "./infrastructure/prisma/prisma-unknown-checkout-resolution-repository";
import { UnknownCheckoutResolutionController } from "./http/unknown-checkout-resolution.controller";
import { authMiddleware, authorizeRole } from "@/middlewares/auth.middleware";

export interface PaymentsCompositionRootOptions {
  client?: PrismaClient;
  catalogReader?: CatalogReader | CatalogReaderPort;
  paymentProvider?: PaymentProviderPort;
}

export function createPaymentsCompositionRoot(options?: PaymentsCompositionRootOptions) {
  validateGuestHoldTokenConfiguration();
  const client = options?.client ?? prisma;

  const holdRepository = new PrismaBookingHoldRepository();
  const slotLock = new PrismaBookingHoldSlotLock();
  const slotValidator = new PrismaBookingHoldSlotValidator();
  const unitOfWork = new PrismaPaymentUnitOfWork(client);
  const timeZoneReader = new PrismaProfessionalTimeZoneReader();
  const payeePaymentConfig = new PrismaPayeePaymentConfiguration();
  const paymentProvider = options?.paymentProvider ?? new MercadoPagoPaymentProviderAdapter();
  const paymentCheckoutRepository = new PrismaPaymentCheckoutRepository();

  const catalogReader: CatalogReaderPort = options?.catalogReader
    ? "getBookableService" in options.catalogReader && options.catalogReader instanceof CatalogReaderAdapter
      ? options.catalogReader
      : new CatalogReaderAdapter(options.catalogReader as CatalogReader)
    : {
        async getBookableService() {
          return null;
        },
      };

  const createBookingHoldUseCase = new CreateBookingHoldUseCase(
    slotLock,
    catalogReader,
    timeZoneReader,
    slotValidator,
    holdRepository,
    unitOfWork,
    payeePaymentConfig,
  );

  const expireBookingHoldUseCase = new ExpireBookingHoldUseCase(
    slotLock,
    holdRepository,
    unitOfWork,
  );

  const guestRetentionRegistrar = new PrismaGuestRetentionRegistrar();
  const appointmentCreator = new PrismaBookingHoldAppointmentCreator(guestRetentionRegistrar);

  const consumeBookingHoldUseCase = new ConsumeBookingHoldUseCase(
    slotLock,
    holdRepository,
    unitOfWork,
    appointmentCreator,
  );

  const createBookingHoldCheckoutUseCase = new CreateBookingHoldCheckoutUseCase(
    holdRepository,
    slotLock,
    paymentCheckoutRepository,
    payeePaymentConfig,
    paymentProvider,
    unitOfWork,
  );
  const webhookProcessor = new PrismaMercadoPagoWebhookProcessor(
    paymentProvider,
    consumeBookingHoldUseCase,
    client,
    slotLock,
  );
  const webhookController = new MercadoPagoWebhookController(webhookProcessor);
  const unknownCheckoutResolutionRepository = new PrismaUnknownCheckoutResolutionRepository();
  const resolveUnknownCheckoutUseCase = new ResolveUnknownCheckoutUseCase(
    slotLock,
    unitOfWork,
    unknownCheckoutResolutionRepository,
  );
  const unknownCheckoutResolutionController = new UnknownCheckoutResolutionController(resolveUnknownCheckoutUseCase);

  const bookingHoldController = new BookingHoldController(
    createBookingHoldUseCase,
    holdRepository,
    createBookingHoldCheckoutUseCase,
    paymentCheckoutRepository,
  );

  const bookingHoldRouter = createBookingHoldRouter(bookingHoldController);
  const paymentsRouter = Router();
  paymentsRouter.use(bookingHoldRouter);
  paymentsRouter.post("/admin/attempts/:attemptId/resolve-unknown", authMiddleware, authorizeRole("ADMIN"), unknownCheckoutResolutionController.handle);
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
