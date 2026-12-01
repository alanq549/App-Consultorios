import { describe, expect, it, vi } from "vitest";
import { createPrismaTransactionContext } from "@/shared/database/prisma-transaction-context";
import { PrismaMercadoPagoWebhookProcessor } from "@/modules/payments/infrastructure/prisma/prisma-mercado-pago-webhook-processor";
import type { PaymentProviderPort } from "@/modules/payments/application/ports/payment-provider.port";
import type { ConsumeBookingHoldUseCase } from "@/modules/payments/application/use-cases/consume-booking-hold.use-case";
import type { PrismaClient } from "@prisma/client";
import type { MercadoPagoWebhookNotification } from "@/modules/payments/http/mercado-pago-webhook-signature";

const notification: MercadoPagoWebhookNotification = {
  eventId: "event-approved-1",
  paymentId: "123456789",
  requestId: "request-1",
  action: "payment.updated",
  connectionId: "connection-1",
  connectionSignature: "c".repeat(64),
  payloadHash: "a".repeat(64),
};

function createFixture(paymentOverrides: Record<string, unknown> = {}, inboxStatus = "RECEIVED") {
  const payment = {
    providerPaymentId: notification.paymentId,
    status: "APPROVED" as const,
    amount: "750.00",
    currency: "MXN" as const,
    approvedAt: new Date("2026-11-30T20:00:00.000Z"),
    externalReference: "attempt-ref-1",
    merchantId: "merchant-1",
    rawPayloadHash: "b".repeat(64),
    ...paymentOverrides,
  };
  const attempt = {
    id: "attempt-1",
    status: "PENDING",
    providerPaymentId: null,
    externalReference: "attempt-ref-1",
    paymentIntent: {
      id: "intent-1",
      amount: { toFixed: () => "750.00" },
      currency: "MXN",
      eligibilityStatus: "OPEN",
      merchantConnectionRef: "connection-1",
      collectionAccountId: "merchant-1",
      bookingHold: { id: "hold-1", status: "HELD" },
    },
  };
  const transaction = {
    paymentAttempt: {
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      findUniqueOrThrow: vi.fn().mockResolvedValue({ status: "PENDING" }),
    },
    paymentIntent: { update: vi.fn().mockResolvedValue({}) },
    paymentWebhookInbox: { update: vi.fn().mockResolvedValue({}) },
  };
  const client = {
    paymentWebhookInbox: {
      upsert: vi.fn().mockResolvedValue({ status: inboxStatus }),
      update: vi.fn().mockResolvedValue({}),
    },
    payeeConnection: {
      findFirst: vi.fn().mockResolvedValue({
        id: "connection-1",
        payeeScope: "TENANT",
        payeeId: 1,
        merchantId: "merchant-1",
        environment: "TEST",
      }),
    },
    paymentAttempt: {
      findFirst: vi.fn(({ where }: { where: Record<string, unknown> }) =>
        Promise.resolve(where.providerPaymentId ? null : attempt),
      ),
    },
    $transaction: vi.fn((operation: (tx: typeof transaction) => Promise<unknown>) => operation(transaction)),
  };
  const provider: PaymentProviderPort = {
    createCheckout: vi.fn(),
    getPayment: vi.fn().mockResolvedValue(payment),
    cancelCheckout: vi.fn(),
  };
  const consumeHold = {
    execute: vi.fn(async (input: { onConsumed: (tx: unknown) => Promise<void> }) => {
      await input.onConsumed(createPrismaTransactionContext(transaction as never));
      return { success: true, status: "CONSUMED", idempotent: false };
    }),
  };
  const processor = new PrismaMercadoPagoWebhookProcessor(
    provider,
    consumeHold as unknown as ConsumeBookingHoldUseCase,
    client as unknown as PrismaClient,
  );
  return { processor, provider, consumeHold, client, transaction };
}

describe("PrismaMercadoPagoWebhookProcessor", () => {
  it("verifies the provider snapshot before atomically consuming the hold and completing the inbox event", async () => {
    const fixture = createFixture();

    await expect(fixture.processor.process(notification)).resolves.toEqual({
      duplicate: false,
      status: "PROCESSED",
    });

    expect(fixture.provider.getPayment).toHaveBeenCalledWith(
      notification.paymentId,
      "connection-1",
      { payeeScope: "TENANT", payeeId: 1, environment: "TEST" },
    );
    expect(fixture.consumeHold.execute).toHaveBeenCalledOnce();
    expect(fixture.transaction.paymentAttempt.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "attempt-1", status: { in: ["CREATING", "PENDING", "OUTCOME_UNKNOWN", "APPROVED"] } },
        data: expect.objectContaining({
          status: "APPROVED",
          providerPaymentId: notification.paymentId,
        }),
      }),
    );
    expect(fixture.transaction.paymentIntent.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ eligibilityStatus: "RESOLVED" }) }),
    );
    expect(fixture.transaction.paymentWebhookInbox.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "PROCESSED" }) }),
    );
  });

  it("blocks reconciliation and does not consume the hold when authoritative amount mismatches", async () => {
    const fixture = createFixture({ amount: "1.00" });

    await expect(fixture.processor.process(notification)).resolves.toEqual({
      duplicate: false,
      status: "RECONCILIATION_REQUIRED",
    });

    expect(fixture.consumeHold.execute).not.toHaveBeenCalled();
    expect(fixture.transaction.paymentIntent.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ eligibilityStatus: "RECONCILIATION_REQUIRED" }),
      }),
    );
    expect(fixture.transaction.paymentWebhookInbox.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "RECONCILIATION_REQUIRED",
          lastErrorCode: "PAYMENT_SNAPSHOT_MISMATCH",
        }),
      }),
    );
  });

  it("does not fetch or process an already persisted event", async () => {
    const fixture = createFixture({}, "PROCESSED");

    await expect(fixture.processor.process(notification)).resolves.toEqual({
      duplicate: true,
      status: "PROCESSED",
    });

    expect(fixture.provider.getPayment).not.toHaveBeenCalled();
    expect(fixture.consumeHold.execute).not.toHaveBeenCalled();
  });
});
