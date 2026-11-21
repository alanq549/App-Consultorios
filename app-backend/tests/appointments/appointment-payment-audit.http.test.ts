import { afterEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";
import { JwtAccessTokenService } from "@/modules/identity/infrastructure/jwt-access-token-service";
import { AppointmentsController } from "@/modules/appointments/appointments.controller";
import { authMiddleware } from "@/middlewares/auth.middleware";
import { errorHandler } from "@/shared/http/errorHandler";

const app = express();
app.get("/api/appointments/:id/payment-audit", authMiddleware, AppointmentsController.paymentAudit);
app.use(errorHandler);

describe("Appointment payment audit HTTP contract", () => {
  const tokens = new JwtAccessTokenService();
  afterEach(() => vi.restoreAllMocks());

  it("returns one bounded transition page and does not expose READ audit events", async () => {
    const read = vi.fn().mockResolvedValue({
      events: [{
        id: 51,
        action: "TRANSITION",
        fromStatus: "PENDING",
        toStatus: "CONFIRMED",
        actorRef: "user:22",
        reasonCode: "MANUAL_PAYMENT_RECEIVED",
        occurredAt: "2030-01-01T00:00:00.000Z",
      }],
      nextCursor: 51,
    });
    AppointmentsController.injectDependencies({ readAppointmentPaymentAuditUseCase: { execute: read } as never });

    const response = await request(app)
      .get("/api/appointments/91/payment-audit?limit=10&cursor=40")
      .set("Authorization", `Bearer ${tokens.sign({ id: 22, role: "ADMIN" })}`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      events: [{
        id: 51,
        action: "TRANSITION",
        fromStatus: "PENDING",
        toStatus: "CONFIRMED",
        actorRef: "user:22",
        reasonCode: "MANUAL_PAYMENT_RECEIVED",
        occurredAt: "2030-01-01T00:00:00.000Z",
      }],
      nextCursor: 51,
    });
    expect(read).toHaveBeenCalledWith(22, 91, { limit: 10, cursor: 40 });
  });

  it("rejects limits larger than 100 at the HTTP boundary", async () => {
    const read = vi.fn();
    AppointmentsController.injectDependencies({ readAppointmentPaymentAuditUseCase: { execute: read } as never });
    const response = await request(app)
      .get("/api/appointments/91/payment-audit?limit=101")
      .set("Authorization", `Bearer ${tokens.sign({ id: 22, role: "ADMIN" })}`);

    expect(response.status).toBe(400);
    expect(read).not.toHaveBeenCalled();
  });
});
