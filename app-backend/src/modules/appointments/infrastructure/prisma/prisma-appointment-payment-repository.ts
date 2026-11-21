import type { AppointmentPaymentRepositoryPort } from "../../application/ports/appointment-payment-repository.port";
import type { PaymentStatusValue } from "../../domain/appointment-lifecycle-policy";
import { extractPrismaClientFromContext } from "@/shared/database/prisma-transaction-context";
import type { TransactionContext } from "@/shared/types/transaction-context";

export class PrismaAppointmentPaymentRepository implements AppointmentPaymentRepositoryPort {
  async findPaymentOwnerState(appointmentId: number, tx: TransactionContext) {
    const db = extractPrismaClientFromContext(tx);
    const row = await db.appointment.findUnique({ where: { id: appointmentId }, select: { payment: true, professional: { select: { userId: true } } } });
    return row ? { payment: row.payment as PaymentStatusValue, professionalOwnerUserId: row.professional.userId } : null;
  }

  async findCommand(appointmentId: number, commandId: string, tx: TransactionContext) {
    const db = extractPrismaClientFromContext(tx);
    const row = await db.appointmentPaymentTransition.findUnique({ where: { appointmentId_commandId: { appointmentId, commandId } }, select: { actorRef: true, toStatus: true, reasonCode: true } });
    return row ? { actorRef: row.actorRef ?? "", toStatus: row.toStatus as PaymentStatusValue, reasonCode: row.reasonCode } : null;
  }

  async compareAndSetPayment(appointmentId: number, from: PaymentStatusValue, to: PaymentStatusValue, tx: TransactionContext): Promise<boolean> {
    const db = extractPrismaClientFromContext(tx);
    const changed = await db.appointment.updateMany({ where: { id: appointmentId, payment: from }, data: { payment: to } });
    return changed.count === 1;
  }

  async appendTransition(input: { appointmentId: number; from: PaymentStatusValue; to: PaymentStatusValue; actorUserId: number; reasonCode: string; commandId: string }, tx: TransactionContext): Promise<void> {
    const db = extractPrismaClientFromContext(tx);
    await db.appointmentPaymentTransition.create({ data: { appointmentId: input.appointmentId, action: "TRANSITION", fromStatus: input.from, toStatus: input.to, actorType: "USER", actorRef: `user:${input.actorUserId}`, reasonCode: input.reasonCode, commandId: input.commandId } });
  }

  async findProfessionalOwner(appointmentId: number, tx: TransactionContext): Promise<number | null> {
    const db = extractPrismaClientFromContext(tx);
    const row = await db.appointment.findUnique({ where: { id: appointmentId }, select: { professional: { select: { userId: true } } } });
    return row?.professional.userId ?? null;
  }

  listTransitions(appointmentId: number, cursor: number | undefined, take: number, tx: TransactionContext) {
    const db = extractPrismaClientFromContext(tx);
    return db.appointmentPaymentTransition.findMany({
      where: { appointmentId, action: "TRANSITION", ...(cursor ? { id: { gt: cursor } } : {}) },
      orderBy: { id: "asc" },
      take,
      select: { id: true, fromStatus: true, toStatus: true, actorRef: true, reasonCode: true, occurredAt: true },
    });
  }

  async appendReadAudit(appointmentId: number, actorUserId: number, tx: TransactionContext): Promise<void> {
    const db = extractPrismaClientFromContext(tx);
    await db.appointmentPaymentTransition.create({ data: { appointmentId, action: "READ", actorType: "USER", actorRef: `user:${actorUserId}` } });
  }
}
