import { NotificationType } from "@prisma/client";
import { extractPrismaClientFromContext } from "@/shared/database/prisma-transaction-context";
import type { OutboxNotificationConsumer } from "../../application/ports/outbox-notification-consumer.port";
import type { AppointmentEventEnvelope } from "../../application/ports/appointment-event-publisher.port";

interface AppointmentNotificationPayload {
  appointmentId: number;
  clientUserId: number | null;
  professionalUserId: number;
  toStatus?: "CONFIRMED" | "CANCELLED" | "COMPLETED";
  cancelledBy?: "SYSTEM" | "PROFESSIONAL" | "CLIENT";
}

function readPayload(event: AppointmentEventEnvelope): AppointmentNotificationPayload {
  const payload = event.payload;
  if (
    !Number.isSafeInteger(payload.appointmentId) ||
    !Number.isSafeInteger(payload.professionalUserId) ||
    !(payload.clientUserId === null || Number.isSafeInteger(payload.clientUserId))
  ) throw new Error("INVALID_APPOINTMENT_OUTBOX_PAYLOAD");
  return payload as unknown as AppointmentNotificationPayload;
}

export class PrismaOutboxNotificationConsumer implements OutboxNotificationConsumer {
  async consume(event: AppointmentEventEnvelope, txContext: Parameters<typeof extractPrismaClientFromContext>[0]): Promise<void> {
    if (event.eventType !== "APPOINTMENT_CREATED" && event.eventType !== "APPOINTMENT_STATUS_CHANGED") return;
    const payload = readPayload(event);
    const notifications: Array<{
      userId: number;
      appointmentId: number;
      type: NotificationType;
      title: string;
      message: string;
      isRead: false;
      sourceEventId: string;
    }> = [];
    const add = (userId: number | null, type: NotificationType, title: string, message: string) => {
      if (userId !== null) notifications.push({ userId, appointmentId: payload.appointmentId, type, title, message, isRead: false, sourceEventId: event.eventId });
    };

    if (event.eventType === "APPOINTMENT_CREATED") {
      add(payload.clientUserId, NotificationType.APPOINTMENT_CREATED, "Cita creada", "Tu cita ha sido registrada");
      add(payload.professionalUserId, NotificationType.APPOINTMENT_CREATED, "Nueva cita", "Tienes una nueva cita agendada");
    } else if (payload.toStatus === "CONFIRMED") {
      add(payload.clientUserId, NotificationType.APPOINTMENT_CONFIRMED, "Cita confirmada", "Tu cita ha sido confirmada por el profesional");
      add(payload.professionalUserId, NotificationType.APPOINTMENT_CONFIRMED, "Cita confirmada", "Has confirmado la cita exitosamente");
    } else if (payload.toStatus === "COMPLETED") {
      add(payload.clientUserId, NotificationType.APPOINTMENT_COMPLETED, "Cita completada", "Tu cita ha finalizado. Déjanos tu opinión.");
      add(payload.professionalUserId, NotificationType.APPOINTMENT_COMPLETED, "La cita fue marcada como completada", "La cita fue marcada como completada");
    } else if (payload.toStatus === "CANCELLED") {
      const by = payload.cancelledBy ?? "SYSTEM";
      const clientMessage = by === "SYSTEM"
        ? "La cita fue cancelada automáticamente por no confirmarse a tiempo"
        : by === "CLIENT" ? "La cita fue cancelada por el cliente" : "La cita fue cancelada por el profesional";
      const professionalMessage = by === "CLIENT"
        ? "La cita fue cancelada por el cliente"
        : by === "SYSTEM" ? "La cita fue cancelada automáticamente" : "La cita fue cancelada por ti";
      add(payload.clientUserId, NotificationType.APPOINTMENT_CANCELLED, "Cita cancelada", clientMessage);
      add(payload.professionalUserId, NotificationType.APPOINTMENT_CANCELLED, "Cita cancelada", professionalMessage);
    } else {
      throw new Error("INVALID_APPOINTMENT_STATUS_OUTBOX_PAYLOAD");
    }

    const db = extractPrismaClientFromContext(txContext);
    if (notifications.length) await db.notification.createMany({ data: notifications, skipDuplicates: true });
  }
}
