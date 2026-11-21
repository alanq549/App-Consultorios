import { Prisma } from "@prisma/client";
import { extractPrismaClientFromContext } from "@/shared/database/prisma-transaction-context";
import type { AppointmentOutboxPort, AppointmentCreatedEvent, AppointmentOutboxMessage } from "../../application/ports/appointment-outbox.port";

export class PrismaAppointmentOutbox implements AppointmentOutboxPort {
  async enqueueCreated(event: AppointmentCreatedEvent, tx: Parameters<typeof extractPrismaClientFromContext>[0]): Promise<void> {
    const db = extractPrismaClientFromContext(tx);
    const appointment = await db.appointment.findUnique({
      where: { id: event.appointmentId },
      select: { lifecycleVersion: true },
    });
    if (!appointment) throw new Error("AppointmentOutbox requiere una cita persistida en la transacción.");
    return this.enqueue({
      aggregateId: event.appointmentId,
      aggregateVersion: appointment.lifecycleVersion,
      eventOrdinal: 0,
      eventType: "APPOINTMENT_CREATED",
      payload: event as unknown as Record<string, unknown>,
    }, tx);
  }

  async enqueue(event: AppointmentOutboxMessage, tx: Parameters<typeof extractPrismaClientFromContext>[0]): Promise<void> {
    const db = extractPrismaClientFromContext(tx);
    await db.appointmentOutboxEvent.create({
      data: {
        aggregateId: event.aggregateId,
        aggregateVersion: event.aggregateVersion,
        eventOrdinal: event.eventOrdinal,
        eventType: event.eventType,
        payload: event.payload as unknown as Prisma.InputJsonValue,
      },
    });
  }
}
