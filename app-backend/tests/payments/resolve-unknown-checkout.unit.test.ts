import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { PrismaPaymentUnitOfWork } from "@/modules/payments/infrastructure/prisma/prisma-payment-unit-of-work";
import { PrismaUnknownCheckoutResolutionRepository } from "@/modules/payments/infrastructure/prisma/prisma-unknown-checkout-resolution-repository";
import {
  ResolveUnknownCheckoutUseCase,
  UnknownCheckoutResolutionError,
} from "@/modules/payments/application/use-cases/resolve-unknown-checkout.use-case";

function fixture(overrides: Record<string, unknown> = {}) {
  const attempt = {
    id: "attempt-1",
    status: "OUTCOME_UNKNOWN",
    providerPaymentId: null,
    providerPreferenceId: null,
    paymentIntent: {
      id: "intent-1",
      eligibilityStatus: "OPEN",
      bookingHold: {
        id: "hold-1",
        status: "HELD",
        heldExpiresAt: new Date("2035-01-01"),
        professionalProfileId: 3,
        serviceId: 8,
      },
    },
    ...overrides,
  };
  const tx = {
    paymentAttempt: {
      findUnique: vi.fn().mockResolvedValue(attempt),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    paymentIntent: {
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    paymentAttemptResolutionAudit: { create: vi.fn().mockResolvedValue({}) },
  };
  const client = {
    $transaction: vi.fn((fn: (value: typeof tx) => unknown) => fn(tx)),
  };
  const slotLock = { lockSlotForHold: vi.fn().mockResolvedValue(undefined) };
  const unitOfWork = new PrismaPaymentUnitOfWork(client as unknown as PrismaClient);
  const repository = new PrismaUnknownCheckoutResolutionRepository();
  const useCase = new ResolveUnknownCheckoutUseCase(
    slotLock,
    unitOfWork,
    repository,
    () => new Date("2030-01-01"),
  );
  return { useCase, tx, slotLock };
}

describe("ResolveUnknownCheckoutUseCase", () => {
  it("reopens only an unexpired hold and records the operator evidence atomically", async () => {
    const { useCase, tx, slotLock } = fixture();
    await expect(
      useCase.execute({
        attemptId: "attempt-1",
        actorUserId: 42,
        evidence: "MP support ticket MP-123 confirms no preference was created",
      }),
    ).resolves.toEqual({
      attemptId: "attempt-1",
      status: "REJECTED",
      retryAllowed: true,
    });
    expect(slotLock.lockSlotForHold).toHaveBeenCalledWith(3, 8, expect.anything());
    expect(tx.paymentIntent.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ eligibilityStatus: "OPEN" }),
      }),
    );
    expect(tx.paymentAttemptResolutionAudit.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorUserId: 42,
        action: "CONFIRMED_PREFERENCE_NOT_CREATED",
        evidence: expect.stringContaining("MP-123"),
      }),
    });
  });

  it("does not resolve an attempt when the provider preference is already known", async () => {
    const { useCase, tx } = fixture({ providerPreferenceId: "preference-1" });
    await expect(
      useCase.execute({
        attemptId: "attempt-1",
        actorUserId: 42,
        evidence: "Reviewed merchant activity and ticket MP-123",
      }),
    ).rejects.toMatchObject<Partial<UnknownCheckoutResolutionError>>({
      code: "ATTEMPT_NOT_RESOLVABLE",
    });
    expect(tx.paymentAttempt.updateMany).not.toHaveBeenCalled();
    expect(tx.paymentAttemptResolutionAudit.create).not.toHaveBeenCalled();
  });
});
