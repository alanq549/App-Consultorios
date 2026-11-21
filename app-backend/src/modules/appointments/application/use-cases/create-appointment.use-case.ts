import type { CreateAppointmentDTO, AppointmentResponseDTO } from "../../appointments.dto";
import type { ClientProfileLookupPort } from "../ports/client-profile-lookup.port";
import type { AppointmentUnitOfWork } from "../ports/appointment-unit-of-work.port";
import type { ReservationLockPort } from "../ports/reservation-lock.port";
import type { AppointmentOutboxPort } from "../ports/appointment-outbox.port";
import type { TransactionContext } from "@/shared/types/transaction-context";
import { ClientProfileNotFoundError } from "../../domain/appointment-errors";

export interface CreateAppointmentInput {
  actorUserId: number;
  tenantId: number;
  data: CreateAppointmentDTO;
}

export interface AuthenticatedBookingPort {
  book(input: {
    clientProfileId: number;
    tenantId: number;
    data: CreateAppointmentDTO;
    tx: TransactionContext;
  }): Promise<AppointmentResponseDTO | null>;
}

/** Application orchestration for an authenticated booking; all reads/writes share its UoW. */
export class CreateAppointmentUseCase {
  constructor(
    private readonly clients: ClientProfileLookupPort,
    private readonly unitOfWork: AppointmentUnitOfWork,
    private readonly reservationLocks: ReservationLockPort,
    private readonly booking: AuthenticatedBookingPort,
    private readonly outbox: AppointmentOutboxPort,
  ) {}

  async execute(input: CreateAppointmentInput): Promise<AppointmentResponseDTO | null> {
    const appointment = await this.unitOfWork.run(async (tx) => {
      const clientProfileId = await this.clients.findProfileIdByUserId(input.actorUserId, tx);
      if (clientProfileId === null) throw new ClientProfileNotFoundError("Perfil de cliente no existe");

      await this.reservationLocks.lockForBooking(
        input.data.professionalProfileId,
        input.data.serviceId,
        tx,
      );
      const created = await this.booking.book({
        clientProfileId,
        tenantId: input.tenantId,
        data: input.data,
        tx,
      });
      if (created) {
        await this.outbox.enqueueCreated({
          appointmentId: created.id,
          clientUserId: created.client?.user.id ?? null,
          professionalUserId: created.professional.user.id,
        }, tx);
      }
      return created;
    });
    return appointment;
  }
}
