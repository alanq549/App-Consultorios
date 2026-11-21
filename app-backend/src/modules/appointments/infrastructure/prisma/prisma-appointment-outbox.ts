import { Prisma } from "@prisma/client";
import { extractPrismaClientFromContext } from "@/shared/database/prisma-transaction-context";
import type { AppointmentOutboxPort, AppointmentCreatedEvent } from "../../application/ports/appointment-outbox.port";

export class PrismaAppointmentOutbox implements AppointmentOutboxPort {
  async enqueueCreated(event: AppointmentCreatedEvent, tx: Parameters<typeof extractPrismaClientFromContext>[0]): Promise<void> {
    const db = extractPrismaClientFromContext(tx);
    await db.appointmentOutboxEvent.create({
      data: {
        eventType: "APPOINTMENT_CREATED",
        payload: event as unknown as Prisma.InputJsonValue,
      },
    });
  }
}
