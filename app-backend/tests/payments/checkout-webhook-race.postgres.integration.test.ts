import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { createHash, randomUUID } from "node:crypto";
import { createPrismaTransactionContext } from "@/shared/database/prisma-transaction-context";
import type { TransactionContext } from "@/shared/types/transaction-context";
import { PrismaBookingHoldSlotLock } from "@/modules/payments/infrastructure/prisma/prisma-booking-hold-slot-lock";
import { PrismaBookingHoldRepository } from "@/modules/payments/infrastructure/prisma/prisma-booking-hold-repository";
import { PrismaPaymentCheckoutRepository } from "@/modules/payments/infrastructure/prisma/prisma-payment-checkout-repository";
import { PrismaPaymentUnitOfWork } from "@/modules/payments/infrastructure/prisma/prisma-payment-unit-of-work";
import { PayeePaymentConnection } from "@/modules/payments/domain/payee-connection";
import type { PaymentProviderPort } from "@/modules/payments/application/ports/payment-provider.port";
import { CreateBookingHoldCheckoutUseCase } from "@/modules/payments/application/use-cases/create-booking-hold-checkout.use-case";
import { PrismaMercadoPagoWebhookProcessor } from "@/modules/payments/infrastructure/prisma/prisma-mercado-pago-webhook-processor";
import type { MercadoPagoWebhookNotification } from "@/modules/payments/http/mercado-pago-webhook-signature";
import { AppError } from "@/shared/errors/AppError";
import { assertIsolatedPostgresTestTarget } from "../support/postgres-test-database-guard";

const testUrl = process.env.TEST_DATABASE_URL_PSG;
if (!testUrl) throw new Error("PostgreSQL integration requiere TEST_DATABASE_URL_PSG.");
const client = new PrismaClient({ datasources: { db: { url: testUrl } } });
const previousPaymentEnv = {
  enabled: process.env.PAYMENTS_ENABLED,
  nodeEnv: process.env.NODE_ENV,
  paymentEnvironment: process.env.PAYMENTS_ENVIRONMENT,
  returnUrl: process.env.PAYMENTS_RETURN_BASE_URL,
  notificationUrl: process.env.PAYMENTS_NOTIFICATION_URL,
  webhookSecret: process.env.MERCADOPAGO_WEBHOOK_SECRET,
};

describe.skipIf(process.env.RUN_POSTGRES_INTEGRATION !== "1")("Payments checkout/webhook PostgreSQL race", () => {
  beforeAll(async () => {
    const expected = assertIsolatedPostgresTestTarget({
      url: testUrl!,
      expectedHost: process.env.TEST_DATABASE_HOST,
      applicationHost: process.env.APP_DATABASE_HOST_FOR_TEST_GUARD,
    });
    const rows = await client.$queryRaw<Array<{ database: string }>>`SELECT current_database() AS database`;
    if (rows[0]?.database !== expected.databaseName) throw new Error("Prisma no está conectado a la base PostgreSQL aislada.");
  });

  afterAll(async () => client.$disconnect());
  afterEach(() => {
    for (const [name, value] of Object.entries({
      PAYMENTS_ENABLED: previousPaymentEnv.enabled, NODE_ENV: previousPaymentEnv.nodeEnv,
      PAYMENTS_ENVIRONMENT: previousPaymentEnv.paymentEnvironment,
      PAYMENTS_RETURN_BASE_URL: previousPaymentEnv.returnUrl,
      PAYMENTS_NOTIFICATION_URL: previousPaymentEnv.notificationUrl,
      MERCADOPAGO_WEBHOOK_SECRET: previousPaymentEnv.webhookSecret,
    })) {
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
    }
  });

  it("runs checkout replay behind webhook reconciliation and rejects without returning the stale URL", async () => {
    const suffix = randomUUID();
    const user = await client.user.create({ data: { email: `payments-race-${suffix}@test.invalid`, password: "test", role: "PROFESSIONAL" } });
    const profile = await client.professionalProfile.create({ data: { userId: user.id, name: "Race fixture", description: "Disposable PostgreSQL fixture" } });
    const specialty = await client.specialty.create({ data: { name: `Race ${suffix}` } });
    const service = await client.service.create({ data: { name: `Race ${suffix}`, description: "Fixture", durationMin: 30, price: 100, profileId: profile.id, specialtyId: specialty.id } });
    const now = new Date();
    const hold = await client.bookingHold.create({ data: {
      professionalProfileId: profile.id, serviceId: service.id,
      civilDate: "2031-01-01", appointmentDate: new Date("2031-01-01T00:00:00Z"), startMin: 600, endMin: 630,
      timeZone: "America/Mexico_City", startsAt: new Date("2031-01-01T16:00:00Z"), endsAt: new Date("2031-01-01T16:30:00Z"),
      serviceNameSnapshot: service.name, serviceDescriptionSnapshot: service.description,
      servicePriceSnapshot: 100, serviceCurrencySnapshot: "MXN", serviceDurationMinSnapshot: 30,
      payeeScope: "PROFESSIONAL", payeeId: profile.id, tenantId: 1,
      guestAccessTokenHash: createHash("sha256").update("race-hold-token").digest("hex"),
      collectionPolicyType: "PROFESSIONAL_COLLECTS",
      collectionPolicyPrecedence: "PROFESSIONAL", collectionPolicyVersion: 1, collectionAccountId: "merchant-race",
      collectionEffectiveFrom: now, heldExpiresAt: new Date(now.getTime() + 600_000), expiryPendingUntil: new Date(now.getTime() + 900_000),
    } });
    await client.payeeConnection.create({ data: {
      id: "connection-race", payeeScope: "PROFESSIONAL", payeeId: profile.id, tenantId: 1,
      provider: "MERCADO_PAGO", merchantId: "merchant-race", secretVaultRef: "race-fixture",
      status: "ACTIVE", scopes: ["checkout_pro"], environment: "TEST",
    } });
    const intent = await client.paymentIntent.create({ data: {
      bookingHoldId: hold.id, tenantId: 1, professionalProfileId: profile.id, payeeScope: "PROFESSIONAL", payeeId: profile.id,
      provider: "MERCADO_PAGO", merchantConnectionRef: "connection-race", amount: 100, currency: "MXN",
      collectionPolicyType: "PROFESSIONAL_COLLECTS", collectionPolicyPrecedence: "PROFESSIONAL", collectionPolicyVersion: 1,
      collectionAccountId: "merchant-race", eligibilityStatus: "OPEN", expiresAt: hold.heldExpiresAt,
    } });
    const staleCheckoutUrl = "https://checkout.invalid/stale";
    await client.paymentAttempt.create({ data: {
      paymentIntentId: intent.id, provider: "MERCADO_PAGO", idempotencyKey: randomUUID(),
      externalReference: randomUUID(), status: "PENDING", providerPreferenceId: "preference-race", checkoutUrl: staleCheckoutUrl,
    } });

    let locked!: () => void;
    const webhookHasLock = new Promise<void>((resolve) => { locked = resolve; });
    let continueWebhook!: () => void;
    const releaseWebhook = new Promise<void>((resolve) => { continueWebhook = resolve; });
    const slotLock = new PrismaBookingHoldSlotLock();
    let checkoutLockAttempted!: () => void;
    const checkoutReachedLock = new Promise<void>((resolve) => { checkoutLockAttempted = resolve; });
    const checkoutSlotLock = {
      lockSlotForHold: async (professionalProfileId: number, serviceId: number, tx: TransactionContext) => {
        checkoutLockAttempted();
        await slotLock.lockSlotForHold(professionalProfileId, serviceId, tx);
      },
    };
    const connection = new PayeePaymentConnection({
      id: "connection-race", payeeScope: "PROFESSIONAL", payeeId: profile.id, tenantId: 1,
      provider: "MERCADO_PAGO", merchantId: "merchant-race", secretVaultRef: "race-fixture",
      status: "ACTIVE", scopes: ["checkout_pro"], environment: "TEST", createdAt: now, updatedAt: now,
    });
    const provider: PaymentProviderPort = {
      createCheckout: async () => { throw new Error("Provider must not be called for a reconciled attempt"); },
      getPayment: async () => { throw new Error("Unexpected provider lookup"); },
      cancelCheckout: async () => { throw new Error("Unexpected checkout cancellation"); },
    };
    process.env.PAYMENTS_ENABLED = "true";
    process.env.NODE_ENV = "test";
    process.env.PAYMENTS_ENVIRONMENT = "TEST";
    process.env.PAYMENTS_RETURN_BASE_URL = "https://app.example.test";
    process.env.PAYMENTS_NOTIFICATION_URL = "https://api.example.test";
    process.env.MERCADOPAGO_WEBHOOK_SECRET = "integration-webhook-secret-at-least-32";
    const checkoutUseCase = new CreateBookingHoldCheckoutUseCase(
      new PrismaBookingHoldRepository(), checkoutSlotLock,
      new PrismaPaymentCheckoutRepository(),
      { resolvePayeeConnection: async () => connection }, provider,
      new PrismaPaymentUnitOfWork(client),
    );
    process.env.PAYMENTS_ENVIRONMENT = "TEST";
    const paymentProvider: PaymentProviderPort = {
      createCheckout: vi.fn(async () => { throw new Error("Unexpected preference creation"); }),
      getPayment: vi.fn(async () => ({
        providerPaymentId: "987654321", status: "APPROVED" as const, amount: "100.00", currency: "MXN" as const,
        approvedAt: now, externalReference: await client.paymentAttempt.findFirstOrThrow({ where: { paymentIntentId: intent.id } }).then((attempt) => attempt.externalReference!),
        merchantId: "merchant-race", rawPayloadHash: "a".repeat(64),
      })),
      cancelCheckout: vi.fn(async () => { throw new Error("Unexpected checkout cancellation"); }),
    };
    const paymentAttempt = await client.paymentAttempt.findFirstOrThrow({ where: { paymentIntentId: intent.id } });
    const notification: MercadoPagoWebhookNotification = {
      eventId: `connection-race:${randomUUID()}`, paymentId: "987654321", requestId: randomUUID(),
      action: "payment.updated", connectionId: "connection-race", connectionSignature: "", payloadHash: "b".repeat(64),
    };
    const consumeHold = {
      execute: (input: { onConsumed: (context: TransactionContext) => Promise<void> }) => client.$transaction(async (tx) => {
        const context = createPrismaTransactionContext(tx);
        await slotLock.lockSlotForHold(profile.id, service.id, context);
        locked();
        await releaseWebhook;
        await input.onConsumed(context);
        return { success: true as const, status: "CONSUMED" as const, idempotent: false };
      }),
    };
    const webhookProcessor = new PrismaMercadoPagoWebhookProcessor(
      paymentProvider, consumeHold as never, client, slotLock,
    );
    const webhook = webhookProcessor.process(notification);
    await webhookHasLock;
    const checkoutReplay = checkoutUseCase.execute({ holdId: hold.id, tenantId: 1, holdToken: "race-hold-token" });
    await checkoutReachedLock;
    continueWebhook();
    await expect(webhook).resolves.toMatchObject({ status: "PROCESSED" });
    await expect(checkoutReplay).rejects.toMatchObject<Partial<AppError>>({ code: "CHECKOUT_BLOCKED", statusCode: 409 });
    expect(paymentAttempt.checkoutUrl).toBe(staleCheckoutUrl);
    expect(paymentProvider.createCheckout).not.toHaveBeenCalled();
    const persisted = await client.paymentAttempt.findFirst({ where: { paymentIntentId: intent.id } });
    expect(persisted?.status).toBe("APPROVED");
    expect((await client.paymentIntent.findUnique({ where: { id: intent.id } }))?.eligibilityStatus).toBe("RESOLVED");
  });
});
