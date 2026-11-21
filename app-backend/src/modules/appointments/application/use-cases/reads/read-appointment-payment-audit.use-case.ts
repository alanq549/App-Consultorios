import type { AppointmentPaymentAuditPageDTO } from "../../../appointments.dto";
import type { AppointmentPaymentRepositoryPort } from "../../ports/appointment-payment-repository.port";
import { canReadAppointmentPaymentAudit } from "../../../domain/appointment-lifecycle-policy";
import type { TransactionRunner } from "@/shared/types/transaction-context";
import { AppError } from "@/shared/errors/AppError";

export class ReadAppointmentPaymentAuditUseCase {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly repository: AppointmentPaymentRepositoryPort,
    private readonly capabilityUserIds: readonly number[] = [],
  ) {}

  execute(userId: number, appointmentId: number, pagination: { limit: number; cursor?: number }): Promise<AppointmentPaymentAuditPageDTO> {
    return this.runner.run(async (tx) => {
      const professionalOwnerUserId = await this.repository.findProfessionalOwner(appointmentId, tx);
      if (professionalOwnerUserId === null) throw new AppError("Cita no encontrada", 404);
      if (!canReadAppointmentPaymentAudit({ actorUserId: userId, professionalOwnerUserId, capabilityUserIds: this.capabilityUserIds })) {
        throw new AppError("No autorizado", 403);
      }
      const records = await this.repository.listTransitions(appointmentId, pagination.cursor, pagination.limit + 1, tx);
      await this.repository.appendReadAudit(appointmentId, userId, tx);
      const hasMore = records.length > pagination.limit;
      const page = hasMore ? records.slice(0, pagination.limit) : records;
      return {
        events: page.map((record) => ({ ...record, action: "TRANSITION" as const, occurredAt: record.occurredAt.toISOString() })),
        nextCursor: hasMore ? page[page.length - 1].id : null,
      };
    });
  }
}
