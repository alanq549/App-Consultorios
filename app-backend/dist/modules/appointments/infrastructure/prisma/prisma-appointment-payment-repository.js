"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaAppointmentPaymentRepository = void 0;
const prisma_transaction_context_1 = require("../../../../src/shared/database/prisma-transaction-context");
class PrismaAppointmentPaymentRepository {
    async findPaymentOwnerState(appointmentId, tx) {
        const db = (0, prisma_transaction_context_1.extractPrismaClientFromContext)(tx);
        const row = await db.appointment.findUnique({ where: { id: appointmentId }, select: { payment: true, professional: { select: { userId: true } } } });
        return row ? { payment: row.payment, professionalOwnerUserId: row.professional.userId } : null;
    }
    async findCommand(appointmentId, commandId, tx) {
        const db = (0, prisma_transaction_context_1.extractPrismaClientFromContext)(tx);
        const row = await db.appointmentPaymentTransition.findUnique({ where: { appointmentId_commandId: { appointmentId, commandId } }, select: { actorRef: true, toStatus: true, reasonCode: true } });
        return row ? { actorRef: row.actorRef ?? "", toStatus: row.toStatus, reasonCode: row.reasonCode } : null;
    }
    async compareAndSetPayment(appointmentId, from, to, tx) {
        const db = (0, prisma_transaction_context_1.extractPrismaClientFromContext)(tx);
        const changed = await db.appointment.updateMany({ where: { id: appointmentId, payment: from }, data: { payment: to } });
        return changed.count === 1;
    }
    async appendTransition(input, tx) {
        const db = (0, prisma_transaction_context_1.extractPrismaClientFromContext)(tx);
        await db.appointmentPaymentTransition.create({ data: { appointmentId: input.appointmentId, action: "TRANSITION", fromStatus: input.from, toStatus: input.to, actorType: "USER", actorRef: `user:${input.actorUserId}`, reasonCode: input.reasonCode, commandId: input.commandId } });
    }
    async findProfessionalOwner(appointmentId, tx) {
        const db = (0, prisma_transaction_context_1.extractPrismaClientFromContext)(tx);
        const row = await db.appointment.findUnique({ where: { id: appointmentId }, select: { professional: { select: { userId: true } } } });
        return row?.professional.userId ?? null;
    }
    listTransitions(appointmentId, cursor, take, tx) {
        const db = (0, prisma_transaction_context_1.extractPrismaClientFromContext)(tx);
        return db.appointmentPaymentTransition.findMany({
            where: { appointmentId, action: "TRANSITION", ...(cursor ? { id: { gt: cursor } } : {}) },
            orderBy: { id: "asc" },
            take,
            select: { id: true, fromStatus: true, toStatus: true, actorRef: true, reasonCode: true, occurredAt: true },
        });
    }
    async appendReadAudit(appointmentId, actorUserId, tx) {
        const db = (0, prisma_transaction_context_1.extractPrismaClientFromContext)(tx);
        await db.appointmentPaymentTransition.create({ data: { appointmentId, action: "READ", actorType: "USER", actorRef: `user:${actorUserId}` } });
    }
}
exports.PrismaAppointmentPaymentRepository = PrismaAppointmentPaymentRepository;
