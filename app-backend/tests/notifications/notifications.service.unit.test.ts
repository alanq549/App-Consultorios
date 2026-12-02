import { beforeEach, describe, expect, it, vi } from "vitest";

const prismaMock = vi.hoisted(() => ({
  tenantMembership: { findUnique: vi.fn() },
  notification: { findMany: vi.fn(), updateMany: vi.fn(), findFirst: vi.fn() },
}));

vi.mock("@/shared/database/prisma", () => ({ default: prismaMock }));

import { NotificationService } from "@/modules/notifications/notifications.service";
import { NotificationController } from "@/modules/notifications/notifications.controller";

describe("NotificationService actor and tenant scoping", () => {
  beforeEach(() => vi.clearAllMocks());

  it("limits tenant-scoped reads to the selected tenant and preserves keyset ordering", async () => {
    prismaMock.tenantMembership.findUnique.mockResolvedValue({ status: "ACTIVE", tenant: { status: "ACTIVE" } });
    prismaMock.notification.findMany.mockResolvedValue([]);

    await NotificationService.getUserNotifications(31, 26, { id: 90, createdAt: new Date("2026-10-01T00:00:00Z") }, 8);

    expect(prismaMock.tenantMembership.findUnique).toHaveBeenCalledWith({
      where: { userId_tenantId: { userId: 31, tenantId: 8 } },
      select: { status: true, tenant: { select: { status: true } } },
    });

    expect(prismaMock.notification.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        userId: 31,
        OR: [{ tenantIdSnapshot: null }, { tenantIdSnapshot: 8 }],
        AND: [{ OR: [{ createdAt: { lt: new Date("2026-10-01T00:00:00Z") } }, { createdAt: new Date("2026-10-01T00:00:00Z"), id: { lt: 90 } }] }],
      },
      take: 26,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    }));
  });

  it("scopes mark-as-read by both actor and selected tenant", async () => {
    prismaMock.tenantMembership.findUnique.mockResolvedValue({ status: "ACTIVE", tenant: { status: "ACTIVE" } });
    prismaMock.notification.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.notification.findFirst.mockResolvedValue({ id: 44, userId: 31 });

    await NotificationService.markAsRead(44, 31, 8);

    expect(prismaMock.notification.updateMany).toHaveBeenCalledWith({
      where: { id: 44, userId: 31, OR: [{ tenantIdSnapshot: null }, { tenantIdSnapshot: 8 }] },
      data: { isRead: true },
    });
  });

  it("does not expose tenant-scoped rows without a selected tenant", async () => {
    prismaMock.notification.findMany.mockResolvedValue([]);

    await NotificationService.getUserNotifications(31);

    expect(prismaMock.tenantMembership.findUnique).not.toHaveBeenCalled();
    expect(prismaMock.notification.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: 31, tenantIdSnapshot: null } }));
  });

  it("rechaza listados cuando el usuario no tiene membresía", async () => {
    prismaMock.tenantMembership.findUnique.mockResolvedValue(null);

    await expect(NotificationService.getUserNotifications(31, 25, undefined, 8)).rejects.toMatchObject({ statusCode: 403, code: "TENANT_CONTEXT_UNAVAILABLE" });
    expect(prismaMock.notification.findMany).not.toHaveBeenCalled();
  });

  it("rechaza marcar una notificación con membresía revocada", async () => {
    prismaMock.tenantMembership.findUnique.mockResolvedValue({ status: "SUSPENDED", tenant: { status: "ACTIVE" } });

    await expect(NotificationService.markAsRead(44, 31, 8)).rejects.toMatchObject({ statusCode: 403, code: "TENANT_CONTEXT_UNAVAILABLE" });
    expect(prismaMock.notification.updateMany).not.toHaveBeenCalled();
  });

  it("rechaza un tenant inactivo aunque la membresía siga activa", async () => {
    prismaMock.tenantMembership.findUnique.mockResolvedValue({ status: "ACTIVE", tenant: { status: "INACTIVE" } });

    await expect(NotificationService.getUserNotifications(31, 25, undefined, 8)).rejects.toMatchObject({ statusCode: 403, code: "TENANT_CONTEXT_UNAVAILABLE" });
    expect(prismaMock.notification.findMany).not.toHaveBeenCalled();
  });

  it("rechaza un cursor keyset firmado que fue alterado", async () => {
    const previousSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = "unit-test-cursor-secret";
    const req = {
      user: { id: 31 },
      query: { limit: "10", cursor: "eyJ2IjoxLCJpZCI6MSwiY3JlYXRlZEF0IjoiMjAyNi0xMC0wMVQwMDowMDowMC4wMDBaIn0.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" },
      get: () => undefined,
    } as never;
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() };

    try {
      await NotificationController.getNotificationsV2(req, res as never);
      expect(res.status).toHaveBeenCalledWith(400);
      expect(prismaMock.notification.findMany).not.toHaveBeenCalled();
    } finally {
      if (previousSecret === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = previousSecret;
    }
  });
});
