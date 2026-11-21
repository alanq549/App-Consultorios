"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CreateAppointmentUseCase = void 0;
const appointment_errors_1 = require("../../domain/appointment-errors");
/** Application orchestration for an authenticated booking; all reads/writes share its UoW. */
class CreateAppointmentUseCase {
    constructor(clients, unitOfWork, reservationLocks, booking, outbox) {
        this.clients = clients;
        this.unitOfWork = unitOfWork;
        this.reservationLocks = reservationLocks;
        this.booking = booking;
        this.outbox = outbox;
    }
    async execute(input) {
        const appointment = await this.unitOfWork.run(async (tx) => {
            const clientProfileId = await this.clients.findProfileIdByUserId(input.actorUserId, tx);
            if (clientProfileId === null)
                throw new appointment_errors_1.ClientProfileNotFoundError("Perfil de cliente no existe");
            await this.reservationLocks.lockForBooking(input.data.professionalProfileId, input.data.serviceId, tx);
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
exports.CreateAppointmentUseCase = CreateAppointmentUseCase;
