import { describe, expect, it, vi } from "vitest";
import { CreateAppointmentUseCase } from "@/modules/appointments/application/use-cases/create-appointment.use-case";
import { ClientProfileNotFoundError } from "@/modules/appointments/domain/appointment-errors";
import type { TransactionContext, TransactionRunner } from "@/shared/types/transaction-context";

const input = {
  actorUserId: 42,
  tenantId: 9,
  data: { professionalProfileId: 77, serviceId: 13, date: "2031-04-03", startMin: 600 },
};
const appointment = {
  id: 501,
  date: "2031-04-03T00:00:00.000Z",
  startMin: 600,
  endMin: 630,
  status: "PENDING",
  service: { id: 13, name: "Consultation", description: "Fixture", durationMin: 30, price: "100.00" },
  professional: { id: 77, name: "Professional", user: { id: 88, email: "pro@example.test" } },
  client: { id: 99, name: "Client", user: { id: 42, email: "client@example.test" } },
};

describe("CreateAppointmentUseCase", () => {
  it("resolves the actor, takes locks, and enqueues the event in the same UoW", async () => {
    const tx = { transactionId: "same-uow" } as TransactionContext;
    const order: string[] = [];
    const runner: TransactionRunner = {
      async run(work) {
        order.push("begin");
        const result = await work(tx);
        order.push("commit");
        return result;
      },
    };
    const clients = { findProfileIdByUserId: vi.fn(async (userId: number, context?: TransactionContext) => {
      expect(userId).toBe(input.actorUserId);
      expect(context).toBe(tx);
      order.push("resolve-client");
      return 99;
    }) };
    const locks = { lockForBooking: vi.fn(async (profileId: number, serviceId: number, context: TransactionContext) => {
      expect([profileId, serviceId]).toEqual([77, 13]);
      expect(context).toBe(tx);
      order.push("lock-profile-service");
    }) };
    const booking = { book: vi.fn(async ({ clientProfileId, tenantId, tx: context }: any) => {
      expect({ clientProfileId, tenantId, context }).toEqual({ clientProfileId: 99, tenantId: 9, context: tx });
      order.push("book");
      return appointment as any;
    }) };
    const outbox = { enqueueCreated: vi.fn(async (event, context) => {
      expect(context).toBe(tx);
      expect(event).toEqual({ appointmentId: 501, clientUserId: 42, professionalUserId: 88 });
      order.push("outbox");
    }), enqueue: vi.fn(async () => {}) };
    const useCase = new CreateAppointmentUseCase(clients, runner, locks, booking, outbox);

    await expect(useCase.execute(input)).resolves.toEqual(appointment);
    expect(order).toEqual(["begin", "resolve-client", "lock-profile-service", "book", "outbox", "commit"]);
  });

  it("rejects a missing client profile before taking reservation locks", async () => {
    const tx = {} as TransactionContext;
    const locks = { lockForBooking: vi.fn(async () => {}) };
    const booking = { book: vi.fn() };
    const useCase = new CreateAppointmentUseCase(
      { findProfileIdByUserId: async () => null },
      { run: async (work) => work(tx) },
      locks,
      booking as any,
      { enqueueCreated: async () => {}, enqueue: async () => {} },
    );

    await expect(useCase.execute(input)).rejects.toBeInstanceOf(ClientProfileNotFoundError);
    expect(locks.lockForBooking).not.toHaveBeenCalled();
    expect(booking.book).not.toHaveBeenCalled();
  });

  it("does not emit a created notification when Catalog returns no reservable service", async () => {
    const outbox = { enqueueCreated: vi.fn(), enqueue: vi.fn(async () => {}) };
    const useCase = new CreateAppointmentUseCase(
      { findProfileIdByUserId: async () => 99 },
      { run: async (work) => work({} as TransactionContext) },
      { lockForBooking: async () => {} },
      { book: async () => null },
      outbox,
    );

    await expect(useCase.execute(input)).resolves.toBeNull();
    expect(outbox.enqueueCreated).not.toHaveBeenCalled();
  });
});
