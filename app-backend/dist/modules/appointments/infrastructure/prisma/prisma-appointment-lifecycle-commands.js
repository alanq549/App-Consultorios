"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaAppointmentLifecycleCommands = void 0;
const appointments_read_mapper_1 = require("../../appointments-read.mapper");
const appointment_lifecycle_policy_1 = require("../../domain/appointment-lifecycle-policy");
const AppError_1 = require("../../../../src/shared/errors/AppError");
const prisma_transaction_context_1 = require("../../../../src/shared/database/prisma-transaction-context");
const appointment_datetime_1 = require("@/shared/time/appointment-datetime");
const prisma_appointment_lifecycle_processor_1 = require("./prisma-appointment-lifecycle-processor");
const prisma_appointment_outbox_1 = require("./prisma-appointment-outbox");
const appointment_transaction_policy_1 = require("./appointment-transaction-policy");
const appointmentInclude = {
    service: true,
    professional: {
        include: {
            user: true,
            specialties: { where: { status: "APPROVED" }, include: { specialty: true } },
        },
    },
    clientProfile: { include: { user: true } },
    guest: true,
};
/** PostgreSQL adapter for authenticated lifecycle commands and their transactional outbox events. */
class PrismaAppointmentLifecycleCommands {
    constructor(runner = new prisma_transaction_context_1.PrismaTransactionRunner(undefined, appointment_transaction_policy_1.APPOINTMENT_TRANSACTION_TIMEOUT_MS), outbox = new prisma_appointment_outbox_1.PrismaAppointmentOutbox()) {
        this.runner = runner;
        this.outbox = outbox;
    }
    confirmByProfessional(userId, appointmentId) {
        return this.updateByProfessional(userId, appointmentId, "CONFIRMED");
    }
    cancelByProfessional(userId, appointmentId) {
        return this.updateByProfessional(userId, appointmentId, "CANCELLED");
    }
    async cancelByClient(userId, appointmentId) {
        try {
            const updated = await this.runner.run(async (tx) => {
                const db = (0, prisma_transaction_context_1.extractPrismaClientFromContext)(tx);
                const client = await db.clientProfile.findUnique({ where: { userId }, select: { id: true, userId: true } });
                if (!client)
                    throw new AppError_1.AppError("Perfil de cliente no encontrado", 404);
                const current = await db.appointment.findUnique({ where: { id: appointmentId } });
                if (!current)
                    throw new AppError_1.AppError("Cita no encontrada", 404);
                if (current.clientProfileId !== client.id)
                    throw new AppError_1.AppError("No autorizado", 403);
                this.assertTransition(current, "CANCELLED", "CLIENT_PARTICIPANT");
                const changed = await db.appointment.updateMany({
                    where: { id: appointmentId, clientProfileId: client.id, status: current.status, lifecycleVersion: current.lifecycleVersion },
                    data: { status: "CANCELLED", lifecycleVersion: { increment: 1 } },
                });
                if (changed.count !== 1)
                    throw new AppError_1.AppError("La cita fue modificada por otro proceso", 409);
                const appointment = await db.appointment.findUnique({ where: { id: appointmentId }, include: appointmentInclude });
                if (!appointment)
                    throw new AppError_1.AppError("Cita no encontrada", 404);
                await this.outbox.enqueue({
                    aggregateId: appointment.id,
                    aggregateVersion: appointment.lifecycleVersion,
                    eventOrdinal: 0,
                    eventType: "APPOINTMENT_STATUS_CHANGED",
                    payload: {
                        appointmentId,
                        clientUserId: client.userId,
                        professionalUserId: appointment.professional.userId,
                        fromStatus: current.status,
                        toStatus: "CANCELLED",
                        cancelledBy: "CLIENT",
                        actor: { type: "CLIENT", userId },
                    },
                }, tx);
                return appointment;
            });
            return (0, appointments_read_mapper_1.mapAppointmentToDTO)(updated, !!updated.guest);
        }
        catch (error) {
            this.rethrowPolicyError(error);
        }
    }
    processSystemTransitions(now) {
        return (0, prisma_appointment_lifecycle_processor_1.processAppointmentLifecycle)(now);
    }
    async updateByProfessional(userId, appointmentId, status) {
        try {
            const result = await this.runner.run(async (tx) => {
                const db = (0, prisma_transaction_context_1.extractPrismaClientFromContext)(tx);
                const profile = await db.professionalProfile.findUnique({ where: { userId }, select: { id: true } });
                if (!profile)
                    throw new AppError_1.AppError("Profesional no encontrado", 404);
                const current = await db.appointment.findUnique({ where: { id: appointmentId }, include: appointmentInclude });
                if (!current)
                    throw new AppError_1.AppError("Cita no encontrada", 404);
                if (current.professionalProfileId !== profile.id)
                    throw new AppError_1.AppError("No autorizado", 403);
                this.assertTransition(current, status, "PROFESSIONAL_OWNER");
                const changed = await db.appointment.updateMany({
                    where: { id: appointmentId, status: current.status, lifecycleVersion: current.lifecycleVersion },
                    data: { status, lifecycleVersion: { increment: 1 } },
                });
                if (changed.count !== 1)
                    throw new AppError_1.AppError("La cita fue modificada por otro proceso", 409);
                const updated = await db.appointment.findUnique({ where: { id: appointmentId }, include: appointmentInclude });
                if (!updated)
                    throw new AppError_1.AppError("Cita no encontrada", 404);
                await this.outbox.enqueue({
                    aggregateId: updated.id,
                    aggregateVersion: updated.lifecycleVersion,
                    eventOrdinal: 0,
                    eventType: "APPOINTMENT_STATUS_CHANGED",
                    payload: {
                        appointmentId,
                        clientUserId: updated.clientProfile?.userId ?? null,
                        professionalUserId: updated.professional.userId,
                        fromStatus: current.status,
                        toStatus: status,
                        cancelledBy: status === "CANCELLED" ? "PROFESSIONAL" : undefined,
                        actor: { type: "PROFESSIONAL", userId },
                    },
                }, tx);
                return updated;
            });
            return (0, appointments_read_mapper_1.mapAppointmentToDTO)(result, !!result.guest);
        }
        catch (error) {
            this.rethrowPolicyError(error);
        }
    }
    assertTransition(appointment, to, actor) {
        const instants = (0, appointment_datetime_1.tryAppointmentInstants)(appointment);
        (0, appointment_lifecycle_policy_1.assertAppointmentLifecycleTransition)({
            from: appointment.status,
            to,
            actor,
            now: new Date(),
            startsAt: instants?.startsAt ?? null,
            endsAt: instants?.endsAt ?? null,
        });
    }
    rethrowPolicyError(error) {
        if (error instanceof appointment_lifecycle_policy_1.AppointmentTransitionRejectedError) {
            throw new AppError_1.AppError(error.message, error.code === "ACTOR" ? 403 : 409, error.code);
        }
        throw error;
    }
}
exports.PrismaAppointmentLifecycleCommands = PrismaAppointmentLifecycleCommands;
