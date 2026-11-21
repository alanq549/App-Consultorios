// src/modules/appointments/appointments.controller.ts
import { Request, Response, NextFunction } from "express";
import {
  CreateAppointmentSchema,
  CreateGuestAppointmentSchema,
  UpdateAppointmentStatusSchema,
  UpdateAppointmentPaymentSchema,
  ReadAppointmentPaymentAuditQuerySchema,
  AppointmentReadPageQuerySchema,
} from "./appointments.dto";
import {
  parseCivilDate,
  InvalidCivilDateError,
} from "@/shared/time/zoned-datetime";
import { mapScheduleErrorToHttp } from "@/modules/scheduling";
import type { AvailabilityQuery } from "@/modules/scheduling";
import { CreateGuestAppointmentUseCase } from "./application/use-cases/guest/create-guest-appointment.use-case";
import { ApplyGuestLegalHoldUseCase } from "./application/use-cases/retention/apply-guest-legal-hold.use-case";
import { ReleaseGuestLegalHoldUseCase } from "./application/use-cases/retention/release-guest-legal-hold.use-case";
import { RetryGuestRetentionJobUseCase } from "./application/use-cases/retention/retry-guest-retention-job.use-case";
import { CreateAppointmentUseCase } from "./application/use-cases/create-appointment.use-case";
import { RedriveAppointmentOutboxUseCase } from "./application/use-cases/lifecycle/redrive-appointment-outbox.use-case";
import { z } from "zod";
import { GetAppointmentHistoryUseCase } from "./application/use-cases/reads/get-appointment-history.use-case";
import { GetUpcomingAppointmentsUseCase } from "./application/use-cases/reads/get-upcoming-appointments.use-case";
import { ConfirmAppointmentUseCase } from "./application/use-cases/lifecycle/confirm-appointment.use-case";
import { CancelAppointmentUseCase } from "./application/use-cases/lifecycle/cancel-appointment.use-case";
import { InvalidAppointmentReadCursorError } from "./application/use-cases/reads/appointment-read-cursor";
import { UpdateAppointmentPaymentUseCase } from "./application/use-cases/lifecycle/update-appointment-payment.use-case";
import { ReadAppointmentPaymentAuditUseCase } from "./application/use-cases/reads/read-appointment-payment-audit.use-case";

export interface AppointmentsControllerDependencies {
  createAppointmentUseCase?: CreateAppointmentUseCase;
  createGuestAppointmentUseCase?: CreateGuestAppointmentUseCase;
  applyGuestLegalHoldUseCase?: ApplyGuestLegalHoldUseCase;
  releaseGuestLegalHoldUseCase?: ReleaseGuestLegalHoldUseCase;
  retryGuestRetentionJobUseCase?: RetryGuestRetentionJobUseCase;
  confirmAppointmentUseCase?: ConfirmAppointmentUseCase;
  cancelAppointmentUseCase?: CancelAppointmentUseCase;
  redriveAppointmentOutboxUseCase?: RedriveAppointmentOutboxUseCase;
  getAppointmentHistoryUseCase?: GetAppointmentHistoryUseCase;
  getUpcomingAppointmentsUseCase?: GetUpcomingAppointmentsUseCase;
  availabilityQuery?: AvailabilityQuery;
  updateAppointmentPaymentUseCase?: UpdateAppointmentPaymentUseCase;
  readAppointmentPaymentAuditUseCase?: ReadAppointmentPaymentAuditUseCase;
}

export class AppointmentsController {
  private static dependencies?: AppointmentsControllerDependencies;

  static injectDependencies(deps: AppointmentsControllerDependencies): void {
    this.dependencies = deps;
  }

  private static getCreateGuestUseCase(): CreateGuestAppointmentUseCase {
    const useCase = this.dependencies?.createGuestAppointmentUseCase;
    if (!useCase) throw new Error("La reserva guest no está configurada.");
    return useCase;
  }

  private static getCreateAppointmentUseCase(): CreateAppointmentUseCase {
    const useCase = this.dependencies?.createAppointmentUseCase;
    if (!useCase) throw new Error("La reserva autenticada no está configurada.");
    return useCase;
  }

  private static getApplyLegalHoldUseCase(): ApplyGuestLegalHoldUseCase {
    const useCase = this.dependencies?.applyGuestLegalHoldUseCase;
    if (!useCase) throw new Error("La aplicación de legal hold no está configurada en el composition root.");
    return useCase;
  }

  private static getReleaseLegalHoldUseCase(): ReleaseGuestLegalHoldUseCase {
    const useCase = this.dependencies?.releaseGuestLegalHoldUseCase;
    if (!useCase) throw new Error("La liberación de legal hold no está configurada en el composition root.");
    return useCase;
  }

  private static getRetryRetentionJobUseCase(): RetryGuestRetentionJobUseCase {
    const useCase = this.dependencies?.retryGuestRetentionJobUseCase;
    if (!useCase) throw new Error("El reintento de retención no está configurado en el composition root.");
    return useCase;
  }

  // Crear una cita autenticada (cliente)
  static async create(req: Request, res: Response, next: NextFunction) {
    try {
      const tenantId = res.locals.tenantId as number;

      // 2️⃣ Validar + tipar con Zod
      const data = CreateAppointmentSchema.parse(req.body);

      // 3️⃣ Crear la cita
      const appointment = await AppointmentsController.getCreateAppointmentUseCase().execute({
        actorUserId: req.user!.id,
        tenantId,
        data,
      });

      // Recurso de reserva no encontrado: respuesta uniforme (D0-2) sin revelar cuál recurso falta.
      if (appointment === null) {
        return res.status(404).json({
          message: "No se encontró el profesional o servicio solicitado",
        });
      }

      return res.status(201).json(appointment);
    } catch (err) {
      next(err);
    }
  }

  // Crear cita para guests (cliente no registrado/ocasional)
  static async createGuest(req: Request, res: Response, next: NextFunction) {
    try {
      // Validar la data con Zod (schema para guests)
      const guestData = CreateGuestAppointmentSchema.parse(req.body);
      const tenantId = res.locals.tenantId as number;

      // IP segura y encabezado de idempotencia (D0-2)
      const ip =
        req.ip ||
        (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() ||
        "127.0.0.1";
      const idempotencyKey =
        req.headers["idempotency-key"] || req.headers["Idempotency-Key"];

      const useCase = AppointmentsController.getCreateGuestUseCase();
      const result = await useCase.execute({
        tenantId,
        ip,
        idempotencyKeyHeader: idempotencyKey,
        data: guestData,
      });

      // Recurso de reserva no encontrado: respuesta uniforme (D0-2) sin revelar cuál recurso falta.
      if (result === null) {
        return res.status(404).json({
          message: "No se encontró el profesional o servicio solicitado",
        });
      }

      // Replay idempotente (D0-2): respuesta mínima sin PII ni snapshots
      if (result.type === "REPLAY") {
        res.setHeader("Idempotency-Replayed", "true");
        return res.status(200).json({
          appointmentId: result.appointmentId,
          replayed: true,
        });
      }

      return res.status(201).json(result.appointment);
    } catch (err) {
      next(err);
    }
  }

  // Actualizar estado de cita (confirmar o cancelar) solo el profesional puede hacer esto
  static async updateStatus(req: Request, res: Response, next: NextFunction) {
    try {
      // 1️⃣ Validar autenticación
      if (!req.user) {
        throw new Error("No autenticado");
      }

      // 2️⃣ Obtener appointmentId desde params
      const appointmentId = Number(req.params.id);

      if (isNaN(appointmentId)) {
        throw new Error("ID de cita inválido");
      }

      // 3️⃣ Validar body
      const { status } = UpdateAppointmentStatusSchema.parse(req.body);

      // 4️⃣ Llamar al service
      const updated = status === "CONFIRMED"
        ? await AppointmentsController.requireConfirmAppointmentUseCase().execute({ professionalUserId: req.user.id, appointmentId })
        : await AppointmentsController.requireCancelAppointmentUseCase().execute({ actor: "PROFESSIONAL", userId: req.user.id, appointmentId });

      res.json(updated);
    } catch (err) {
      next(err);
    }
  }

  // POST /:id/cancel — solo el participante cliente, nunca un guest, puede cancelar su cita.
  static async cancelByClient(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw new Error("No autenticado");
      const appointmentId = Number(req.params.id);
      if (!Number.isSafeInteger(appointmentId) || appointmentId <= 0) {
        throw new Error("ID de cita inválido");
      }
      const updated = await AppointmentsController.requireCancelAppointmentUseCase().execute({ actor: "CLIENT", userId: req.user.id, appointmentId });
      return res.json(updated);
    } catch (error) {
      next(error);
    }
  }

  private static requireConfirmAppointmentUseCase(): ConfirmAppointmentUseCase {
    const useCase = this.dependencies?.confirmAppointmentUseCase;
    if (!useCase) throw new Error("La confirmación de citas no está configurada.");
    return useCase;
  }

  private static requireCancelAppointmentUseCase(): CancelAppointmentUseCase {
    const useCase = this.dependencies?.cancelAppointmentUseCase;
    if (!useCase) throw new Error("La cancelación de citas no está configurada.");
    return useCase;
  }

  static async redriveOutboxEvent(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw new Error("No autenticado");
      const eventId = z.string().uuid().parse(req.params.eventId);
      const input = z.object({
        reasonCode: z.string().trim().min(1).max(80),
        reasonText: z.string().trim().max(500).optional(),
      }).parse(req.body);
      const useCase = this.dependencies?.redriveAppointmentOutboxUseCase;
      if (!useCase) throw new Error("Outbox redrive no está configurado.");
      await useCase.execute({ actorUserId: req.user.id, eventId, ...input });
      return res.status(202).json({ eventId, status: "PENDING" });
    } catch (error) { next(error); }
  }

  static async recordOutboxDeadDecision(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw new Error("No autenticado");
      const eventId = z.string().uuid().parse(req.params.eventId);
      const input = z.object({
        action: z.enum(["KEEP_DEAD", "REQUEST_POLICY_CHANGE"]),
        reasonCode: z.string().trim().min(1).max(80),
        reasonText: z.string().trim().max(500).optional(),
      }).parse(req.body);
      const useCase = this.dependencies?.redriveAppointmentOutboxUseCase;
      if (!useCase) throw new Error("Outbox redrive no está configurado.");
      await useCase.recordDeadEventDecision({ actorUserId: req.user.id, eventId, ...input });
      return res.status(201).json({ eventId, action: input.action });
    } catch (error) { next(error); }
  }

  static async updatePayment(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw new Error("No autenticado");
      const appointmentId = Number(req.params.id);
      if (!Number.isSafeInteger(appointmentId) || appointmentId <= 0) throw new Error("ID de cita inválido");
      const input = UpdateAppointmentPaymentSchema.parse(req.body);
      const useCase = AppointmentsController.dependencies?.updateAppointmentPaymentUseCase;
      if (!useCase) throw new Error("La actualización de pago no está configurada.");
      return res.json(await useCase.execute({ userId: req.user.id, appointmentId, ...input }));
    } catch (error) { next(error); }
  }

  static async paymentAudit(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw new Error("No autenticado");
      const appointmentId = Number(req.params.id);
      if (!Number.isSafeInteger(appointmentId) || appointmentId <= 0) throw new Error("ID de cita inválido");
      const pagination = ReadAppointmentPaymentAuditQuerySchema.parse(req.query);
      const useCase = AppointmentsController.dependencies?.readAppointmentPaymentAuditUseCase;
      if (!useCase) throw new Error("La auditoría de pago no está configurada.");
      return res.json(await useCase.execute(req.user.id, appointmentId, pagination));
    } catch (error) { next(error); }
  }

  // Historial de todas las citas del usuario
  static async history(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw new Error("No autenticado");
      const useCase = AppointmentsController.dependencies?.getAppointmentHistoryUseCase;
      if (!useCase) throw new Error("La lectura de historial no está configurada.");
      const appointments = await useCase.execute(req.user.id);
      res.json(appointments);
    } catch (err) {
      next(err);
    }
  }

  // Próximas citas del usuario
  static async upcoming(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw new Error("No autenticado");
      const useCase = AppointmentsController.dependencies?.getUpcomingAppointmentsUseCase;
      if (!useCase) throw new Error("La lectura de próximas citas no está configurada.");
      const appointments = await useCase.execute(req.user.id);
      res.json(appointments);
    } catch (err) {
      next(err);
    }
  }

  static async historyV2(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw new Error("No autenticado");
      const query = AppointmentReadPageQuerySchema.parse(req.query);
      const useCase = AppointmentsController.dependencies?.getAppointmentHistoryUseCase;
      if (!useCase) throw new Error("La lectura paginada de citas no está configurada.");
      return res.json(await useCase.executePage({ userId: req.user.id, ...query }));
    } catch (error) {
      if (error instanceof InvalidAppointmentReadCursorError) {
        return res.status(400).json({ message: "Cursor de citas inválido" });
      }
      next(error);
    }
  }

  static async upcomingV2(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw new Error("No autenticado");
      const query = AppointmentReadPageQuerySchema.parse(req.query);
      const useCase = AppointmentsController.dependencies?.getUpcomingAppointmentsUseCase;
      if (!useCase) throw new Error("La lectura paginada de citas no está configurada.");
      return res.json(await useCase.executePage({ userId: req.user.id, ...query }));
    } catch (error) {
      if (error instanceof InvalidAppointmentReadCursorError) {
        return res.status(400).json({ message: "Cursor de citas inválido" });
      }
      next(error);
    }
  }

  // GET /api/appointments/availability?professionalId=1&serviceId=2&date=2026-01-14
  static async availability(req: Request, res: Response, next: NextFunction) {
    try {
      const professionalProfileId = Number(req.query.professionalId);
      const serviceId = Number(req.query.serviceId);
      const dateStr = req.query.date as string;
      const tenantId = res.locals.tenantId as number;

      if (!professionalProfileId || !serviceId || !dateStr) {
        return res.status(400).json({ message: "Faltan parámetros" });
      }

      let civil;
      try {
        civil = parseCivilDate(dateStr);
      } catch (err) {
        if (err instanceof InvalidCivilDateError) {
          return res.status(400).json({ message: "Fecha inválida" });
        }
        throw err;
      }

      const availability = AppointmentsController.dependencies?.availabilityQuery;
      if (!availability) throw new Error("La consulta de disponibilidad no está configurada.");
      const slots = await availability.execute({ professionalProfileId, serviceId, civil, tenantId });

      if (slots === null) {
        return res.status(404).json({
          message: "No se encontró el profesional o servicio solicitado",
        });
      }

      return res.json(slots);
    } catch (err) {
      next(mapScheduleErrorToHttp(err));
    }
  }

  // Endpoints administrativos de Legal Hold y reintentos (D0-12)
  static async applyLegalHold(req: Request, res: Response, next: NextFunction) {
    try {
      const guestId = Number(req.params.guestId);
      const { reasonCode, reasonText, holdId } = req.body;
      const useCase = AppointmentsController.getApplyLegalHoldUseCase();
      const result = await useCase.execute({
        actorUserId: req.user!.id,
        guestId,
        reasonCode,
        reasonText,
        holdId,
      });
      return res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  }

  static async releaseLegalHold(req: Request, res: Response, next: NextFunction) {
    try {
      const guestId = Number(req.params.guestId);
      const { holdId, reasonCode, reasonText } = req.body;
      const useCase = AppointmentsController.getReleaseLegalHoldUseCase();
      await useCase.execute({
        actorUserId: req.user!.id,
        guestId,
        holdId,
        reasonCode,
        reasonText,
      });
      return res.status(200).json({ message: "Retención legal liberada exitosamente" });
    } catch (err) {
      next(err);
    }
  }

  static async retryRetentionJob(req: Request, res: Response, next: NextFunction) {
    try {
      const guestId = Number(req.params.guestId);
      const { reasonCode, reasonText } = req.body;
      const useCase = AppointmentsController.getRetryRetentionJobUseCase();
      await useCase.execute({
        actorUserId: req.user!.id,
        guestId,
        reasonCode,
        reasonText,
      });
      return res.status(200).json({ message: "Job de retención reactivado exitosamente" });
    } catch (err) {
      next(err);
    }
  }
}
