"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.UpdateAppointmentPaymentUseCase = void 0;
const appointment_lifecycle_policy_1 = require("../../../domain/appointment-lifecycle-policy");
const AppError_1 = require("../../../../../src/shared/errors/AppError");
class UpdateAppointmentPaymentUseCase {
    constructor(runner, repository, hooks = {}) {
        this.runner = runner;
        this.repository = repository;
        this.hooks = hooks;
    }
    async execute(input) {
        try {
            return await this.runner.run(async (tx) => {
                const appointment = await this.repository.findPaymentOwnerState(input.appointmentId, tx);
                if (!appointment)
                    throw new AppError_1.AppError("Cita no encontrada", 404);
                if (appointment.professionalOwnerUserId !== input.userId)
                    throw new AppError_1.AppError("No autorizado", 403);
                const prior = await this.repository.findCommand(input.appointmentId, input.commandId, tx);
                if (prior) {
                    if (prior.actorRef !== `user:${input.userId}` || prior.toStatus !== input.status || prior.reasonCode !== input.reasonCode) {
                        throw new AppError_1.AppError("commandId ya fue usado para otro comando", 409);
                    }
                    return { payment: prior.toStatus, replayed: true };
                }
                (0, appointment_lifecycle_policy_1.assertPaymentTransition)({ from: appointment.payment, to: input.status, actor: "PROFESSIONAL_OWNER", reasonCode: input.reasonCode });
                await this.hooks.afterReadBeforeCompareAndSet?.();
                const changed = await this.repository.compareAndSetPayment(input.appointmentId, appointment.payment, input.status, tx);
                if (!changed) {
                    const concurrent = await this.repository.findCommand(input.appointmentId, input.commandId, tx);
                    if (concurrent && concurrent.actorRef === `user:${input.userId}` && concurrent.toStatus === input.status && concurrent.reasonCode === input.reasonCode) {
                        return { payment: concurrent.toStatus, replayed: true };
                    }
                    throw new AppError_1.AppError("El estado de pago cambió en otro comando", 409);
                }
                await this.repository.appendTransition({
                    appointmentId: input.appointmentId,
                    from: appointment.payment,
                    to: input.status,
                    actorUserId: input.userId,
                    reasonCode: input.reasonCode,
                    commandId: input.commandId,
                }, tx);
                return { payment: input.status, replayed: false };
            });
        }
        catch (error) {
            if (error instanceof appointment_lifecycle_policy_1.PaymentTransitionRejectedError)
                throw new AppError_1.AppError(error.message, 409);
            throw error;
        }
    }
}
exports.UpdateAppointmentPaymentUseCase = UpdateAppointmentPaymentUseCase;
