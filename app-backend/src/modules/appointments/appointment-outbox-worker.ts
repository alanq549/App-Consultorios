import { NotificationType, Prisma, PrismaClient } from "@prisma/client";
import prisma from "@/shared/database/prisma";

interface AppointmentCreatedPayload {
  appointmentId: number;
  clientUserId: number | null;
  professionalUserId: number;
}

function parseCreatedPayload(value: Prisma.JsonValue): AppointmentCreatedPayload {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Evento APPOINTMENT_CREATED con payload inválido");
  }
  const candidate = value as Record<string, unknown>;
  if (
    !Number.isInteger(candidate.appointmentId) ||
    !Number.isInteger(candidate.professionalUserId) ||
    !(candidate.clientUserId === null || Number.isInteger(candidate.clientUserId))
  ) {
    throw new Error("Evento APPOINTMENT_CREATED con payload inválido");
  }
  return candidate as unknown as AppointmentCreatedPayload;
}

/** Delivers durable booking events; notification inserts and acknowledgement share one transaction. */
export async function processAppointmentOutboxBatch(
  batchSize = 50,
  client: PrismaClient = prisma,
  onlyEventId?: number,
): Promise<number> {
  return client.$transaction(async (tx) => {
    const events = await tx.$queryRaw<Array<{ id: number; payload: Prisma.JsonValue }>>`
      SELECT "id", "payload"
      FROM "AppointmentOutboxEvent"
      WHERE "eventType" = 'APPOINTMENT_CREATED'
        AND "processedAt" IS NULL
        AND (${onlyEventId ?? null}::integer IS NULL OR "id" = ${onlyEventId ?? null})
      ORDER BY "createdAt", "id"
      LIMIT ${batchSize}
      FOR UPDATE SKIP LOCKED
    `;

    for (const event of events) {
      const payload = parseCreatedPayload(event.payload);
      const notifications = [
        ...(payload.clientUserId === null ? [] : [{
          userId: payload.clientUserId,
          type: NotificationType.APPOINTMENT_CREATED,
          title: "Cita creada",
          message: "Tu cita ha sido registrada",
          appointmentId: payload.appointmentId,
          isRead: false,
        }]),
        {
          userId: payload.professionalUserId,
          type: NotificationType.APPOINTMENT_CREATED,
          title: "Nueva cita",
          message: "Tienes una nueva cita agendada",
          appointmentId: payload.appointmentId,
          isRead: false,
        },
      ];
      await tx.notification.createMany({ data: notifications });
      await tx.appointmentOutboxEvent.update({
        where: { id: event.id },
        data: { processedAt: new Date(), attempts: { increment: 1 } },
      });
    }
    return events.length;
  });
}
