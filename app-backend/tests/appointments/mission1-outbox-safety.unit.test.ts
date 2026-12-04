import { describe, expect, it, vi } from "vitest";
import { PrismaOutboxNotificationConsumer } from "@/modules/notifications/infrastructure/appointments/prisma-outbox-notification-consumer";
import { notificationOutboxErrorCode } from "@/modules/notifications/infrastructure/prisma/notification-producer-outbox-worker";
import { appointmentOutboxErrorCode } from "@/modules/appointments/infrastructure/prisma/prisma-appointment-outbox-dispatcher";
import { createPrismaTransactionContext } from "@/shared/database/prisma-transaction-context";

describe("Fase 10 Misión 1 — seguridad de outbox", () => {
  it("cuarentena destinatarios que no son participantes reales de la cita", async () => {
    const tx = {
      appointment: {
        findUnique: vi.fn().mockResolvedValue({
          tenantIdSnapshot: 41,
          clientProfile: { userId: 10 },
          professional: { userId: 20 },
        }),
      },
      notificationEventInbox: {
        createMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      notification: {
        createMany: vi.fn(),
      },
    };
    const consumer = new PrismaOutboxNotificationConsumer();

    const disposition = await consumer.consume({
      eventId: "8bd9b822-7f53-4d26-a1b9-78edbb347761",
      aggregateId: 700,
      aggregateVersion: 1,
      eventOrdinal: 0,
      eventType: "APPOINTMENT_CREATED",
      createdAt: new Date("2026-12-02T12:00:00.000Z"),
      payload: {
        appointmentId: 700,
        clientUserId: 999,
        professionalUserId: 20,
        eventVersion: 2,
        audienceScope: "TENANT",
        tenantIdSnapshot: 41,
      },
    }, createPrismaTransactionContext(tx as never));

    expect(disposition).toBe("QUARANTINED");
    expect(tx.notificationEventInbox.createMany).toHaveBeenCalledWith(expect.objectContaining({
      data: [expect.objectContaining({ status: "QUARANTINED" })],
    }));
    expect(tx.notification.createMany).not.toHaveBeenCalled();
  });

  it("no persiste mensajes arbitrarios como códigos de error del dispatcher", () => {
    expect(appointmentOutboxErrorCode(new Error("password=secret db.example.internal SELECT * FROM Users")))
      .toBe("UNKNOWN_DELIVERY_ERROR");
    expect(appointmentOutboxErrorCode(new Error("OUTBOX_LEASE_FENCED")))
      .toBe("OUTBOX_LEASE_FENCED");
  });

  it("no persiste mensajes arbitrarios en mayúsculas como códigos del worker de Notifications", () => {
    expect(notificationOutboxErrorCode(new Error("SECRET_TOKEN_VALUE")))
      .toBe("UNKNOWN_NOTIFICATION_OUTBOX_ERROR");
    expect(notificationOutboxErrorCode(new Error("NOTIFICATION_OUTBOX_LEASE_FENCED")))
      .toBe("NOTIFICATION_OUTBOX_LEASE_FENCED");
  });
});
