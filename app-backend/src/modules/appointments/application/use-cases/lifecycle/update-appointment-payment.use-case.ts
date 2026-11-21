import type { AppointmentPaymentRepositoryPort } from "../../ports/appointment-payment-repository.port";
import type { PaymentStatusValue } from "../../../domain/appointment-lifecycle-policy";
import { assertPaymentTransition, PaymentTransitionRejectedError } from "../../../domain/appointment-lifecycle-policy";
import type { TransactionRunner } from "@/shared/types/transaction-context";
import { AppError } from "@/shared/errors/AppError";

export interface PaymentTransitionExecutionHooks {
  afterReadBeforeCompareAndSet?: () => Promise<void>;
}

export class UpdateAppointmentPaymentUseCase {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly repository: AppointmentPaymentRepositoryPort,
    private readonly hooks: PaymentTransitionExecutionHooks = {},
  ) {}

  async execute(input: { userId: number; appointmentId: number; status: "CONFIRMED" | "FAILED"; reasonCode: string; commandId: string }): Promise<{ payment: PaymentStatusValue; replayed: boolean }> {
    try {
      return await this.runner.run(async (tx) => {
        const appointment = await this.repository.findPaymentOwnerState(input.appointmentId, tx);
        if (!appointment) throw new AppError("Cita no encontrada", 404);
        if (appointment.professionalOwnerUserId !== input.userId) throw new AppError("No autorizado", 403);

        const prior = await this.repository.findCommand(input.appointmentId, input.commandId, tx);
        if (prior) {
          if (prior.actorRef !== `user:${input.userId}` || prior.toStatus !== input.status || prior.reasonCode !== input.reasonCode) {
            throw new AppError("commandId ya fue usado para otro comando", 409);
          }
          return { payment: prior.toStatus, replayed: true };
        }

        assertPaymentTransition({ from: appointment.payment, to: input.status, actor: "PROFESSIONAL_OWNER", reasonCode: input.reasonCode });
        await this.hooks.afterReadBeforeCompareAndSet?.();
        const changed = await this.repository.compareAndSetPayment(input.appointmentId, appointment.payment, input.status, tx);
        if (!changed) {
          const concurrent = await this.repository.findCommand(input.appointmentId, input.commandId, tx);
          if (concurrent && concurrent.actorRef === `user:${input.userId}` && concurrent.toStatus === input.status && concurrent.reasonCode === input.reasonCode) {
            return { payment: concurrent.toStatus, replayed: true };
          }
          throw new AppError("El estado de pago cambió en otro comando", 409);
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
    } catch (error) {
      if (error instanceof PaymentTransitionRejectedError) throw new AppError(error.message, 409);
      throw error;
    }
  }
}
