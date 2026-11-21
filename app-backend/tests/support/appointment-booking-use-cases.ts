import { randomBytes } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import prisma from "@/shared/database/prisma";
import type { CreateAppointmentDTO, CreateGuestAppointmentDTO } from "@/modules/appointments/appointments.dto";
import { CreateAppointmentUseCase } from "@/modules/appointments/application/use-cases/create-appointment.use-case";
import { CreateGuestAppointmentUseCase } from "@/modules/appointments/application/use-cases/guest/create-guest-appointment.use-case";
import { PrismaClientProfileLookup } from "@/modules/appointments/infrastructure/prisma/prisma-client-profile-lookup";
import { PrismaIdempotencyRepository } from "@/modules/appointments/infrastructure/prisma/prisma-idempotency-repository";
import { PrismaGuestRetentionRepository } from "@/modules/appointments/infrastructure/prisma/prisma-guest-retention-repository";
import { PrismaAppointmentOutbox } from "@/modules/appointments/infrastructure/prisma/prisma-appointment-outbox";
import { PrismaReservationLock } from "@/modules/appointments/infrastructure/prisma/prisma-reservation-lock";
import { PrismaAppointmentUnitOfWork } from "@/modules/appointments/infrastructure/prisma/prisma-appointment-unit-of-work";
import type { PrismaAppointmentBookingAdapter } from "@/modules/appointments/infrastructure/prisma/prisma-appointment-booking-adapter";

/** Exercise real booking use cases and their transaction/outbox/idempotency orchestration in DB tests. */
export function createAppointmentBookingUseCases(adapter: PrismaAppointmentBookingAdapter) {
  const unitOfWork = new PrismaAppointmentUnitOfWork();
  const reservationLock = new PrismaReservationLock();
  const outbox = new PrismaAppointmentOutbox();
  const authenticated = new CreateAppointmentUseCase(
    new PrismaClientProfileLookup(),
    unitOfWork,
    reservationLock,
    {
      book: ({ clientProfileId, tenantId, data, tx }) =>
        adapter.createInTransaction(clientProfileId, data, tenantId, tx),
    },
    outbox,
  );
  const guest = new CreateGuestAppointmentUseCase(
    { consume: async () => ({ allowed: true, remaining: 10 }) },
    new PrismaIdempotencyRepository(),
    new PrismaGuestRetentionRepository(),
    {
      book: async (tenantId, data, tx) => {
        return adapter.createGuestInTransaction(data.professionalProfileId, data, tenantId, tx);
      },
    },
    unitOfWork,
    reservationLock,
    outbox,
  );

  return {
    authenticated: (actorUserId: number, tenantId: number, data: CreateAppointmentDTO) =>
      authenticated.execute({ actorUserId, tenantId, data }),
    guest: async (tenantId: number, ip: string, data: CreateGuestAppointmentDTO) => {
      const result = await guest.execute({
        tenantId,
        ip,
        idempotencyKeyHeader: randomBytes(32).toString("base64url"),
        data,
      });
      return result?.type === "CREATED" ? result.appointment : null;
    },
    cleanupGuestIdempotency: (tenantId: number) => prisma.guestIdempotencyRecord.deleteMany({
      where: { tenantId, operation: "create-guest" },
    }),
  };
}

export async function cleanupAppointmentsForProfessional(
  prisma: PrismaClient,
  professionalProfileId: number,
): Promise<void> {
  const appointments = await prisma.appointment.findMany({
    where: { professionalProfileId },
    select: { id: true },
  });
  const appointmentIds = appointments.map(({ id }) => id);
  if (appointmentIds.length > 0) {
    await prisma.appointmentOutboxEvent.deleteMany({
      where: { aggregateId: { in: appointmentIds } },
    });
    await prisma.appointment.deleteMany({ where: { id: { in: appointmentIds } } });
  }
}
