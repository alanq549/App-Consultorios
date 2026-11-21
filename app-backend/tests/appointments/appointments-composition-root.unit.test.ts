import { afterEach, describe, expect, it, vi } from "vitest";
import { createAppointmentsCompositionRoot } from "@/modules/appointments/appointments.wiring";
import { PrismaAppointmentUnitOfWork } from "@/modules/appointments/infrastructure/prisma/prisma-appointment-unit-of-work";
import { PrismaClientProfileLookup } from "@/modules/appointments/infrastructure/prisma/prisma-client-profile-lookup";
import { PrismaReservationLock } from "@/modules/appointments/infrastructure/prisma/prisma-reservation-lock";
import { PrismaAppointmentBookingAdapter } from "@/modules/appointments/infrastructure/prisma/prisma-appointment-booking-adapter";
import { PrismaAppointmentOutbox } from "@/modules/appointments/infrastructure/prisma/prisma-appointment-outbox";
import type { AppointmentResponseDTO } from "@/modules/appointments/appointments.dto";
import type { TransactionContext } from "@/shared/types/transaction-context";

describe("Appointments composition root", () => {
  afterEach(() => vi.restoreAllMocks());

  it("shares one transaction context and resolves actor before profile→offer locks, booking, and outbox", async () => {
    const tx = { transactionId: "root-test-tx" } as TransactionContext;
    const order: string[] = [];
    const appointment: AppointmentResponseDTO = {
      id: 501,
      date: "2031-04-03T00:00:00.000Z",
      startMin: 600,
      endMin: 630,
      status: "PENDING",
      snapshotStatus: "VERIFIED",
      service: { id: 13, name: "Consulta", description: "Fixture", durationMin: 30, price: "100.00", currency: "MXN", valueSource: "HISTORICAL_SNAPSHOT" },
      professional: { id: 77, name: "Profesional", user: { id: 88 } },
      client: { id: 99, name: "Cliente", user: { id: 42 } },
    };

    vi.spyOn(PrismaAppointmentUnitOfWork.prototype, "run").mockImplementation((async (work: (context: TransactionContext) => Promise<unknown>) => {
      order.push("begin");
      const result = await work(tx);
      order.push("commit");
      return result;
    }) as never);
    vi.spyOn(PrismaClientProfileLookup.prototype, "findProfileIdByUserId").mockImplementation(async (_userId, context) => {
      expect(context).toBe(tx);
      order.push("resolve-profile");
      return 99;
    });
    vi.spyOn(PrismaReservationLock.prototype, "lockForBooking").mockImplementation(async (_profileId, _serviceId, context) => {
      expect(context).toBe(tx);
      order.push("lock-professional-profile", "lock-service-offer");
    });
    vi.spyOn(PrismaAppointmentBookingAdapter.prototype, "createInTransaction").mockImplementation(async (_clientProfileId, _data, _tenantId, context) => {
      expect(context).toBe(tx);
      order.push("book");
      return appointment;
    });
    vi.spyOn(PrismaAppointmentOutbox.prototype, "enqueueCreated").mockImplementation(async (_event, context) => {
      expect(context).toBe(tx);
      order.push("outbox");
    });

    const root = createAppointmentsCompositionRoot({
      redisClient: null,
      allowInMemoryFallback: true,
      availabilityQuery: { execute: async () => [] } as never,
      bookingDependencies: {
        catalogReader: {} as never,
        bookableSlotValidator: { validate: async () => undefined } as never,
      },
    });

    await expect(root.createAppointmentUseCase.execute({
      actorUserId: 42,
      tenantId: 9,
      data: { professionalProfileId: 77, serviceId: 13, date: "2031-04-03", startMin: 600 },
    })).resolves.toEqual(appointment);
    expect(order).toEqual([
      "begin",
      "resolve-profile",
      "lock-professional-profile",
      "lock-service-offer",
      "book",
      "outbox",
      "commit",
    ]);
  });
});
