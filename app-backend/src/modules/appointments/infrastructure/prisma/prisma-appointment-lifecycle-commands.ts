import type { AppointmentLifecycleCommandPort } from "../../application/ports/appointment-lifecycle-command.port";
import type { AppointmentOutboxPort } from "../../application/ports/appointment-outbox.port";
import type { AppointmentResponseDTO } from "../../appointments.dto";
import { mapAppointmentToDTO } from "../../appointments-read.mapper";
import {
  AppointmentTransitionRejectedError,
  assertAppointmentLifecycleTransition,
  type AppointmentLifecycleStatus,
} from "../../domain/appointment-lifecycle-policy";
import { AppError } from "@/shared/errors/AppError";
import {
  PrismaTransactionRunner,
  extractPrismaClientFromContext,
} from "@/shared/database/prisma-transaction-context";
import type { TransactionRunner } from "@/shared/types/transaction-context";
import { tryAppointmentInstants } from "@/shared/time/appointment-datetime";
import { processAppointmentLifecycle } from "./prisma-appointment-lifecycle-processor";
import { PrismaAppointmentOutbox } from "./prisma-appointment-outbox";
import { APPOINTMENT_TRANSACTION_TIMEOUT_MS } from "./appointment-transaction-policy";

const appointmentInclude = {
  service: true,
  professional: {
    include: {
      user: true,
      specialties: { where: { status: "APPROVED" as const }, include: { specialty: true } },
    },
  },
  clientProfile: { include: { user: true } },
  guest: true,
};

/** PostgreSQL adapter for authenticated lifecycle commands and their transactional outbox events. */
export class PrismaAppointmentLifecycleCommands implements AppointmentLifecycleCommandPort {
  constructor(
    private readonly runner: TransactionRunner = new PrismaTransactionRunner(undefined, APPOINTMENT_TRANSACTION_TIMEOUT_MS),
    private readonly outbox: AppointmentOutboxPort = new PrismaAppointmentOutbox(),
  ) {}

  confirmByProfessional(userId: number, appointmentId: number): Promise<AppointmentResponseDTO> {
    return this.updateByProfessional(userId, appointmentId, "CONFIRMED");
  }

  cancelByProfessional(userId: number, appointmentId: number): Promise<AppointmentResponseDTO> {
    return this.updateByProfessional(userId, appointmentId, "CANCELLED");
  }

  async cancelByClient(userId: number, appointmentId: number): Promise<AppointmentResponseDTO> {
    try {
      const updated = await this.runner.run(async (tx) => {
        const db = extractPrismaClientFromContext(tx);
        const client = await db.clientProfile.findUnique({ where: { userId }, select: { id: true, userId: true } });
        if (!client) throw new AppError("Perfil de cliente no encontrado", 404);
        const current = await db.appointment.findUnique({ where: { id: appointmentId } });
        if (!current) throw new AppError("Cita no encontrada", 404);
        if (current.clientProfileId !== client.id) throw new AppError("No autorizado", 403);

        this.assertTransition(current, "CANCELLED", "CLIENT_PARTICIPANT");
        const changed = await db.appointment.updateMany({
          where: { id: appointmentId, clientProfileId: client.id, status: current.status, lifecycleVersion: current.lifecycleVersion },
          data: { status: "CANCELLED", lifecycleVersion: { increment: 1 } },
        });
        if (changed.count !== 1) throw new AppError("La cita fue modificada por otro proceso", 409);
        const appointment = await db.appointment.findUnique({ where: { id: appointmentId }, include: appointmentInclude });
        if (!appointment) throw new AppError("Cita no encontrada", 404);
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
      return mapAppointmentToDTO(updated, !!updated.guest);
    } catch (error) {
      this.rethrowPolicyError(error);
    }
  }

  processSystemTransitions(now: Date): Promise<number> {
    return processAppointmentLifecycle(now);
  }

  private async updateByProfessional(
    userId: number,
    appointmentId: number,
    status: "CONFIRMED" | "CANCELLED",
  ): Promise<AppointmentResponseDTO> {
    try {
      const result = await this.runner.run(async (tx) => {
        const db = extractPrismaClientFromContext(tx);
        const profile = await db.professionalProfile.findUnique({ where: { userId }, select: { id: true } });
        if (!profile) throw new AppError("Profesional no encontrado", 404);
        const current = await db.appointment.findUnique({ where: { id: appointmentId }, include: appointmentInclude });
        if (!current) throw new AppError("Cita no encontrada", 404);
        if (current.professionalProfileId !== profile.id) throw new AppError("No autorizado", 403);

        this.assertTransition(current, status, "PROFESSIONAL_OWNER");
        const changed = await db.appointment.updateMany({
          where: { id: appointmentId, status: current.status, lifecycleVersion: current.lifecycleVersion },
          data: { status, lifecycleVersion: { increment: 1 } },
        });
        if (changed.count !== 1) throw new AppError("La cita fue modificada por otro proceso", 409);
        const updated = await db.appointment.findUnique({ where: { id: appointmentId }, include: appointmentInclude });
        if (!updated) throw new AppError("Cita no encontrada", 404);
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
      return mapAppointmentToDTO(result, !!result.guest);
    } catch (error) {
      this.rethrowPolicyError(error);
    }
  }

  private assertTransition(
    appointment: { status: string; startsAt: Date | null; endsAt: Date | null; date: Date; startMin: number; endMin: number; timeZone: string | null },
    to: "CONFIRMED" | "CANCELLED",
    actor: "PROFESSIONAL_OWNER" | "CLIENT_PARTICIPANT",
  ): void {
    const instants = tryAppointmentInstants(appointment);
    assertAppointmentLifecycleTransition({
      from: appointment.status as AppointmentLifecycleStatus,
      to,
      actor,
      now: new Date(),
      startsAt: instants?.startsAt ?? null,
      endsAt: instants?.endsAt ?? null,
    });
  }

  private rethrowPolicyError(error: unknown): never {
    if (error instanceof AppointmentTransitionRejectedError) {
      throw new AppError(error.message, error.code === "ACTOR" ? 403 : 409, error.code);
    }
    throw error;
  }
}
