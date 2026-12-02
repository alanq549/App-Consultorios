// notifications.controller.ts
import { Request, Response } from "express";
import { NotificationService } from "./notifications.service";
import { parseTenantId, TENANT_SELECTOR_HEADER } from "@/modules/tenancy/http/tenancy.dto";
import { NotificationType } from "@prisma/client";
import { AppError } from "@/shared/errors/AppError";
import { createHmac, timingSafeEqual } from "node:crypto";

function cursorSecret(): string {
  const secret = process.env.NOTIFICATION_CURSOR_SECRET ?? process.env.JWT_SECRET;
  if (!secret) throw new Error("JWT_SECRET is required to sign notification cursors");
  return secret;
}

function encodeCursor(value: { id: number; createdAt: Date }): string {
  const payload = Buffer.from(JSON.stringify({ v: 1, id: value.id, createdAt: value.createdAt.toISOString() })).toString("base64url");
  const signature = createHmac("sha256", cursorSecret()).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

function decodeCursor(token: string): { id: number; createdAt: Date } {
  if (token.length > 512) throw new Error("CURSOR_TOO_LARGE");
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra !== undefined || !/^[A-Za-z0-9_-]+$/.test(payload) || !/^[A-Za-z0-9_-]+$/.test(signature)) throw new Error("INVALID_CURSOR_FORMAT");
  const expected = createHmac("sha256", cursorSecret()).update(payload).digest();
  const received = Buffer.from(signature, "base64url");
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) throw new Error("INVALID_CURSOR_SIGNATURE");
  const parsed: unknown = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  if (!parsed || typeof parsed !== "object") throw new Error("INVALID_CURSOR_PAYLOAD");
  const value = parsed as { v?: unknown; id?: unknown; createdAt?: unknown };
  if (value.v !== 1 || !Number.isSafeInteger(value.id) || Number(value.id) < 1 || typeof value.createdAt !== "string") throw new Error("INVALID_CURSOR_PAYLOAD");
  const createdAt = new Date(value.createdAt);
  if (!Number.isFinite(createdAt.getTime()) || createdAt.toISOString() !== value.createdAt) throw new Error("INVALID_CURSOR_DATE");
  return { id: Number(value.id), createdAt };
}

function selectedTenant(req: Request, res: Response): number | null | undefined {
  const raw = req.get(TENANT_SELECTOR_HEADER);
  if (raw === undefined) return null;
  const tenantId = parseTenantId(raw);
  if (tenantId === null) {
    res.status(400).json({ error: "INVALID_TENANT_SELECTOR" });
    return undefined;
  }
  return tenantId;
}

export class NotificationController {
  static async redriveProducerEvent(req: Request, res: Response) {
    const body = req.body as { reasonCode?: unknown; reasonText?: unknown };
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(req.params.eventId) || typeof body.reasonCode !== "string" || !/^[A-Z0-9_]{3,80}$/.test(body.reasonCode) || (body.reasonText !== undefined && typeof body.reasonText !== "string")) return res.status(400).json({ error: "INVALID_REDRIVE_REASON" });
    try {
      await NotificationService.redriveProducerEvent(req.params.eventId, String(req.user!.id), body.reasonCode, body.reasonText as string | undefined);
      return res.status(202).json({ status: "REDRIVE_QUEUED" });
    } catch (error) {
      if (error instanceof AppError) return res.status(error.statusCode).json({ error: error.code, message: error.message });
      throw error;
    }
  }

  static async redriveDelivery(req: Request, res: Response) {
    const deliveryId = Number(req.params.id);
    const body = req.body as { reasonCode?: unknown; reasonText?: unknown };
    if (!Number.isSafeInteger(deliveryId) || deliveryId < 1 || typeof body.reasonCode !== "string" || !/^[A-Z0-9_]{3,80}$/.test(body.reasonCode) || (body.reasonText !== undefined && typeof body.reasonText !== "string")) return res.status(400).json({ error: "INVALID_REDRIVE_REQUEST" });
    try {
      await NotificationService.redriveDelivery(deliveryId, String(req.user!.id), body.reasonCode, body.reasonText as string | undefined);
      return res.status(202).json({ status: "REDRIVE_QUEUED" });
    } catch (error) {
      if (error instanceof AppError) return res.status(error.statusCode).json({ error: error.code, message: error.message });
      throw error;
    }
  }

  static async getEmailPreferences(req: Request, res: Response) {
    res.json(await NotificationService.getEmailPreferences(Number(req.user!.id)));
  }

  static async setEmailPreference(req: Request, res: Response) {
    const type = req.params.type as NotificationType;
    if (!Object.values(NotificationType).includes(type)) return res.status(400).json({ error: "INVALID_NOTIFICATION_TYPE" });
    const body = req.body as { enabled?: unknown; consent?: unknown };
    if (typeof body.enabled !== "boolean" || typeof body.consent !== "boolean") return res.status(400).json({ error: "INVALID_PREFERENCE" });
    res.json(await NotificationService.setEmailPreference(Number(req.user!.id), type, body.enabled, body.consent));
  }

  static async getNotificationsV2(req: Request, res: Response) {
    const userId = Number(req.user!.id);
    const tenantId = selectedTenant(req, res);
    if (tenantId === undefined) return;
    const rawLimit = req.query.limit === undefined ? 25 : Number(req.query.limit);
    if (!Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > 100) return res.status(400).json({ error: "INVALID_LIMIT" });
    let cursor: { id: number; createdAt: Date } | undefined;
    if (req.query.cursor !== undefined) {
      try {
        cursor = decodeCursor(String(req.query.cursor));
      } catch { return res.status(400).json({ error: "INVALID_CURSOR" }); }
    }
    const rows = await NotificationService.getUserNotifications(userId, rawLimit + 1, cursor, tenantId);
    const hasMore = rows.length > rawLimit;
    const items = hasMore ? rows.slice(0, rawLimit) : rows;
    const last = items[items.length - 1];
    const nextCursor = hasMore && last ? encodeCursor(last) : null;
    res.json({ items, nextCursor });
  }

  static async getNotifications(req: Request, res: Response) {
    const userId = Number(req.user!.id); // asumiendo que tienes auth middleware
    const tenantId = selectedTenant(req, res);
    if (tenantId === undefined) return;
    const notifications = await NotificationService.getUserNotifications(userId, 100, undefined, tenantId);
    res.json(notifications);
  }

  static async markAsRead(req: Request, res: Response) {
    const { id } = req.params;
    const notificationId = Number(id);
    if (!Number.isSafeInteger(notificationId) || notificationId < 1) return res.status(404).json({ error: "NOTIFICATION_NOT_FOUND" });
    const tenantId = selectedTenant(req, res);
    if (tenantId === undefined) return;
    const result = await NotificationService.markAsRead(notificationId, Number(req.user!.id), tenantId);
    if (!result) return res.status(404).json({ error: "NOTIFICATION_NOT_FOUND" });
    res.json(result);
  }

  static async markAllAsRead(req: Request, res: Response) {
    const userId = Number(req.user!.id);
    const tenantId = selectedTenant(req, res);
    if (tenantId === undefined) return;
    const result = await NotificationService.markAllAsRead(userId, tenantId);
    res.json(result);
  }
}
