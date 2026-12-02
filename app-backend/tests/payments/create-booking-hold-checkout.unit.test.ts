import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BookingHold } from "@/modules/payments/domain/booking-hold";
import { PayeePaymentConnection } from "@/modules/payments/domain/payee-connection";
import type { BookingHoldRepositoryPort } from "@/modules/payments/application/ports/booking-hold-repository.port";
import type { BookingHoldSlotLockPort } from "@/modules/payments/application/ports/booking-hold-slot-lock.port";
import type {
  ExistingBookingHoldCheckout,
  PaymentCheckoutRepositoryPort,
} from "@/modules/payments/application/ports/payment-checkout-repository.port";
import type { PaymentProviderPort } from "@/modules/payments/application/ports/payment-provider.port";
import type { PayeePaymentConfigurationPort } from "@/modules/payments/application/ports/payee-payment-configuration.port";
import type { PaymentUnitOfWorkPort } from "@/modules/payments/application/ports/payment-unit-of-work.port";
import { CreateBookingHoldCheckoutUseCase } from "@/modules/payments/application/use-cases/create-booking-hold-checkout.use-case";

const now = new Date("2026-11-25T18:00:00.000Z");
const holdToken = "guest-hold-token";
const guestAccessTokenHash = createHash("sha256").update(holdToken).digest("hex");
const previousEnvironment = {
  enabled: process.env.PAYMENTS_ENABLED,
  nodeEnv: process.env.NODE_ENV,
  paymentsEnvironment: process.env.PAYMENTS_ENVIRONMENT,
  frontendUrl: process.env.FRONTEND_URL,
  returnBaseUrl: process.env.PAYMENTS_RETURN_BASE_URL,
  notificationUrl: process.env.PAYMENTS_NOTIFICATION_URL,
  webhookSecret: process.env.MERCADOPAGO_WEBHOOK_SECRET,
};

function createHold() {
  return BookingHold.create({
    id: "hold-test-1",
    slot: {
      professionalProfileId: 10,
      serviceId: 20,
      civilDate: "2026-11-26",
      appointmentDate: new Date("2026-11-26T00:00:00.000Z"),
      startMin: 600,
      endMin: 660,
      timeZone: "America/Mexico_City",
      startsAt: new Date("2026-11-26T16:00:00.000Z"),
      endsAt: new Date("2026-11-26T17:00:00.000Z"),
    },
    commercialSnapshot: {
      serviceName: "Consulta de prueba",
      serviceDescription: "Consulta",
      price: "750.00",
      currency: "MXN",
      durationMin: 60,
      snapshotStatus: "VERIFIED",
    },
    payeeScope: "TENANT",
    payeeId: 1,
    tenantId: 1,
    collectionPolicy: {
      policyType: "TENANT_COLLECTS",
      precedence: "TENANT",
      policyVersion: 1,
      collectionAccountId: "mp-sandbox-seller",
      effectiveFrom: new Date("2026-01-01T00:00:00.000Z"),
    },
    guestAccessTokenHash,
    now,
  });
}

function restoreEnvironment(name: string, value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

describe("CreateBookingHoldCheckoutUseCase", () => {
  beforeEach(() => {
    process.env.PAYMENTS_ENABLED = "true";
    process.env.NODE_ENV = "test";
    process.env.PAYMENTS_ENVIRONMENT = "TEST";
    process.env.FRONTEND_URL = "http://localhost:5173";
    process.env.PAYMENTS_NOTIFICATION_URL = "https://api.example.test";
    process.env.MERCADOPAGO_WEBHOOK_SECRET = "test-webhook-secret-that-is-long-enough-32";
    delete process.env.PAYMENTS_RETURN_BASE_URL;
  });

  afterEach(() => {
    restoreEnvironment("PAYMENTS_ENABLED", previousEnvironment.enabled);
    restoreEnvironment("NODE_ENV", previousEnvironment.nodeEnv);
    restoreEnvironment("PAYMENTS_ENVIRONMENT", previousEnvironment.paymentsEnvironment);
    restoreEnvironment("FRONTEND_URL", previousEnvironment.frontendUrl);
    restoreEnvironment("PAYMENTS_RETURN_BASE_URL", previousEnvironment.returnBaseUrl);
    restoreEnvironment("PAYMENTS_NOTIFICATION_URL", previousEnvironment.notificationUrl);
    restoreEnvironment("MERCADOPAGO_WEBHOOK_SECRET", previousEnvironment.webhookSecret);
  });

  function createFixture(providerResult?: Awaited<ReturnType<PaymentProviderPort["createCheckout"]>>) {
    const hold = createHold();
    let existing: ExistingBookingHoldCheckout | null = null;
    const holds = {
      findHoldById: vi.fn(async () => hold),
    } as unknown as BookingHoldRepositoryPort;
    const slotLock: BookingHoldSlotLockPort = {
      lockSlotForHold: vi.fn().mockResolvedValue(undefined),
    };
    const createIntentWithAttempt = vi.fn<PaymentCheckoutRepositoryPort["createIntentWithAttempt"]>(
      async (intent, attempt) => {
        existing = {
          intentId: intent.id,
          eligibilityStatus: "OPEN",
          attemptId: attempt.id,
          attemptStatus: "CREATING",
          preferenceId: null,
          checkoutUrl: null,
        };
      },
    );
    const payments: PaymentCheckoutRepositoryPort = {
      findLatestForBookingHold: vi.fn(async () => existing),
      createIntentWithAttempt,
      createAttempt: vi.fn(async (attempt) => {
        existing = {
          intentId: attempt.intentId,
          eligibilityStatus: "OPEN",
          attemptId: attempt.id,
          attemptStatus: "CREATING",
          preferenceId: null,
          checkoutUrl: null,
        };
      }),
      markPreferenceCreated: vi.fn(async (attemptId, preferenceId, checkoutUrl) => {
        existing = {
          intentId: existing!.intentId,
          eligibilityStatus: "OPEN",
          attemptId,
          attemptStatus: "PENDING",
          preferenceId,
          checkoutUrl,
        };
      }),
      markOutcomeUnknown: vi.fn(async (attemptId, _errorCode, preferenceId) => {
        existing = {
          intentId: existing!.intentId,
          eligibilityStatus: "OPEN",
          attemptId,
          attemptStatus: "OUTCOME_UNKNOWN",
          preferenceId: preferenceId ?? null,
          checkoutUrl: null,
        };
      }),
      markRejected: vi.fn(async (attemptId) => {
        existing = {
          intentId: existing!.intentId,
          eligibilityStatus: "OPEN",
          attemptId,
          attemptStatus: "REJECTED",
          preferenceId: null,
          checkoutUrl: null,
        };
      }),
      markCancelled: vi.fn(async (attemptId) => {
        existing = {
          intentId: existing!.intentId,
          eligibilityStatus: "OPEN",
          attemptId,
          attemptStatus: "CANCELLED",
          preferenceId: existing?.preferenceId ?? null,
          checkoutUrl: null,
        };
      }),
    };
    const payeeConfig: PayeePaymentConfigurationPort = {
      resolvePayeeConnection: vi.fn().mockResolvedValue(
        new PayeePaymentConnection({
          id: "connection-test-1",
          payeeScope: "TENANT",
          payeeId: 1,
          tenantId: 1,
          provider: "MERCADO_PAGO",
          merchantId: "mp-sandbox-seller",
          secretVaultRef: "mp-test-tenant",
          status: "ACTIVE",
          scopes: ["checkout_pro"],
          environment: "TEST",
          createdAt: now,
          updatedAt: now,
        }),
      ),
    };
    const createCheckout = vi.fn<PaymentProviderPort["createCheckout"]>(
      async (input, _idempotencyKey, _context) =>
        providerResult ?? {
          status: "CREATED",
          session: {
            provider: "MERCADO_PAGO",
            preferenceId: "preference-test-1",
            initPointUrl: "https://www.mercadopago.com.mx/checkout/v1/redirect?pref_id=test",
            expiresAt: input.expiresAt,
            externalReference: input.externalReference,
          },
        },
    );
    const provider: PaymentProviderPort = {
      createCheckout,
      getPayment: vi.fn(),
      cancelCheckout: vi.fn().mockResolvedValue({ status: "CANCELLED", preferenceId: "preference-test-1", cancelledAt: now }),
    };
    const unitOfWork: PaymentUnitOfWorkPort = {
      runInTransaction: async (operation) => operation({} as never),
    };
    const useCase = new CreateBookingHoldCheckoutUseCase(
      holds,
      slotLock,
      payments,
      payeeConfig,
      provider,
      unitOfWork,
      () => now,
    );
    return { useCase, payments, provider, holds, createIntentWithAttempt, createCheckout };
  }

  it("creates a checkout from the hold snapshot and persists before calling the provider", async () => {
    const fixture = createFixture();
    const result = await fixture.useCase.execute({
      holdId: "hold-test-1",
      tenantId: 1,
      holdToken,
    });

    expect(result.replayed).toBe(false);
    expect(result.checkoutUrl).toContain("mercadopago.com.mx");
    expect(fixture.createIntentWithAttempt).toHaveBeenCalledOnce();
    expect(fixture.createCheckout).toHaveBeenCalledOnce();
    expect(fixture.createIntentWithAttempt.mock.invocationCallOrder[0]).toBeLessThan(
      fixture.createCheckout.mock.invocationCallOrder[0],
    );
    expect(fixture.createCheckout).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: "750.00",
        currency: "MXN",
        merchantConnectionRef: "connection-test-1",
        backUrls: {
          success: "http://localhost:5173/payments/checkout/return?result=success&hold_id=hold-test-1",
          pending: "http://localhost:5173/payments/checkout/return?result=pending&hold_id=hold-test-1",
          failure: "http://localhost:5173/payments/checkout/return?result=failure&hold_id=hold-test-1",
        },
        notificationUrl: expect.stringMatching(
          /^https:\/\/api\.example\.test\/api\/payments\/webhooks\/mercado-pago\/connection-test-1\/[a-f0-9]{64}$/,
        ),
      }),
      expect.any(String),
      expect.objectContaining({ environment: "TEST", payeeId: 1 }),
    );
  });

  it("returns the persisted session on replay without creating another provider preference", async () => {
    const fixture = createFixture();
    const first = await fixture.useCase.execute({ holdId: "hold-test-1", tenantId: 1, holdToken });
    const replay = await fixture.useCase.execute({ holdId: "hold-test-1", tenantId: 1, holdToken });

    expect(replay).toEqual({ ...first, replayed: true });
    expect(fixture.createCheckout).toHaveBeenCalledOnce();
  });

  it("keeps an uncertain provider result blocking and does not retry preference creation", async () => {
    const fixture = createFixture({ status: "OUTCOME_UNKNOWN", message: "provider timeout" });
    await expect(
      fixture.useCase.execute({ holdId: "hold-test-1", tenantId: 1, holdToken }),
    ).rejects.toMatchObject({ code: "CHECKOUT_OUTCOME_UNKNOWN", statusCode: 503 });
    await expect(
      fixture.useCase.execute({ holdId: "hold-test-1", tenantId: 1, holdToken }),
    ).rejects.toMatchObject({ code: "CHECKOUT_OUTCOME_UNRESOLVED", statusCode: 409 });

    expect(fixture.payments.markOutcomeUnknown).toHaveBeenCalledOnce();
    expect(fixture.createCheckout).toHaveBeenCalledOnce();
  });

  it("requires possession of the guest hold token and does not call the provider otherwise", async () => {
    const fixture = createFixture();
    await expect(
      fixture.useCase.execute({ holdId: "hold-test-1", tenantId: 1, holdToken: "wrong-token" }),
    ).rejects.toMatchObject({ code: "CHECKOUT_AUTH_REQUIRED", statusCode: 401 });
    expect(fixture.createCheckout).not.toHaveBeenCalled();
  });

  it("keeps checkout disabled unless explicitly enabled", async () => {
    process.env.PAYMENTS_ENABLED = "false";
    const fixture = createFixture();
    await expect(
      fixture.useCase.execute({ holdId: "hold-test-1", tenantId: 1, holdToken }),
    ).rejects.toMatchObject({ code: "CHECKOUT_DISABLED", statusCode: 503 });
    expect(fixture.createCheckout).not.toHaveBeenCalled();
  });
});
