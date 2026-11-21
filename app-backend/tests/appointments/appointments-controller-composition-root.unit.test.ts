import type { NextFunction, Request, Response } from "express";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppointmentsController } from "@/modules/appointments/appointments.controller";

describe("AppointmentsController composition root dependencies", () => {
  afterEach(() => {
    AppointmentsController.injectDependencies({});
  });

  it.each([
    ["applyLegalHold", "aplicación de legal hold"],
    ["releaseLegalHold", "liberación de legal hold"],
    ["retryRetentionJob", "reintento de retención"],
  ] as const)("fails explicitly when %s has not been injected", async (method, message) => {
    AppointmentsController.injectDependencies({});
    const next = vi.fn();
    const req = {
      params: { guestId: "23" },
      body: { holdId: "hold-1", reasonCode: "LEGAL_REQUEST" },
      user: { id: 9, role: "ADMIN" },
    } as unknown as Request;
    const res = {} as Response;

    await AppointmentsController[method](req, res, next as unknown as NextFunction);

    expect(next).toHaveBeenCalledWith(expect.objectContaining({
      message: expect.stringContaining("composition root"),
    }));
    expect(next.mock.calls[0][0].message).toContain(message);
  });
});
