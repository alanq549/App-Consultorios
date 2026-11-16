// src/modules/appointments/appointments.controller.ts
import { Request, Response, NextFunction } from "express";
import { AppointmentService } from "./appointments.service";
import {
  CreateAppointmentSchema,
  CreateGuestAppointmentSchema,
  UpdateAppointmentStatusSchema,
} from "./appointments.dto";
import prisma from "@/shared/database/prisma";
import {
  parseCivilDate,
  InvalidCivilDateError,
} from "@/shared/time/zoned-datetime";
import { mapScheduleErrorToHttp } from "@/modules/scheduling";

export class AppointmentsController {
  // crear una cita
  static async create(req: Request, res: Response, next: NextFunction) {
    try {
      // 1️⃣ Obtener el profile real del usuario
      const clientProfile = await prisma.clientProfile.findUnique({
        where: { userId: req.user!.id },
      });

      if (!clientProfile) {
        throw new Error("Perfil de cliente no existe");
      }

      const clientProfileId = clientProfile.id;
      const tenantId = res.locals.tenantId as number;

      // 2️⃣ Validar + tipar con Zod
      const data = CreateAppointmentSchema.parse(req.body);

      // 3️⃣ Crear la cita
      const appointment = await AppointmentService.create(
        clientProfileId,
        data,
        tenantId,
      );

      // El profesional no pertenece al tenant seleccionado: respuesta uniforme de no encontrado.
      if (appointment === null) {
        return res.status(404).json({
          message: "Perfil profesional no encontrado",
        });
      }

      return res.status(201).json(appointment);
    } catch (err) {
      next(err);
    }
  }

  //crear cita para guests (cliente no registrado/ocasional)
  static async createGuest(req: Request, res: Response, next: NextFunction) {
    try {
      // Validar la data con Zod (schema para guests)
      const guestData = CreateGuestAppointmentSchema.parse(req.body);

      // 1️⃣ Obtener el professionalProfileId desde la data validada
      const professionalProfileId = guestData.professionalProfileId;
      const tenantId = res.locals.tenantId as number;

      // 2️⃣ Crear la cita
      const appointment = await AppointmentService.createGuest(
        professionalProfileId,
        guestData,
        tenantId,
      );

      if (appointment === null) {
        return res.status(404).json({
          message: "Perfil profesional no encontrado",
        });
      }

      return res.status(201).json(appointment);
    } catch (err) {
      next(err);
    }
  }

  // actualizar estado de cita (confirmar o cancelar) solo el profesional puede hacer esto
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
      const updated = await AppointmentService.updateStatusByProfessional(
        req.user.id,
        appointmentId,
        status,
      );

      res.json(updated);
    } catch (err) {
      next(err);
    }
  }

  // Historial de todas las citas del usuario
  static async history(req: Request, res: Response, next: NextFunction) {
    try {
      const appointments = await AppointmentService.getAppointmentsByUser(
        req.user!.id,
      );
      res.json(appointments);
    } catch (err) {
      next(err);
    }
  }

  // Próximas citas del usuario
  static async upcoming(req: Request, res: Response, next: NextFunction) {
    try {
      const appointments =
        await AppointmentService.getUpcomingAppointmentsByUser(req.user!.id);
      res.json(appointments);
    } catch (err) {
      next(err);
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

      /// D0-1: la disponibilidad se pide para una **fecha civil** (`YYYY-MM-DD`) y se interpreta en
      /// la zona del profesional, nunca como fecha local del proceso.
      let civil;
      try {
        civil = parseCivilDate(dateStr);
      } catch (err) {
        if (err instanceof InvalidCivilDateError) {
          return res.status(400).json({ message: "Fecha inválida" });
        }
        throw err;
      }

      const slots = await AppointmentService.getAvailability(
        professionalProfileId,
        serviceId,
        civil,
        tenantId,
      );

      if (slots === null) {
        return res.status(404).json({
          message: "Perfil profesional no encontrado",
        });
      }

      return res.json(slots);
    } catch (err) {
      /// El cálculo de disponibilidad vive en Scheduling (Misión 4); sus errores de dominio —zona
      /// sin configurar o citas irresolubles— se traducen a HTTP antes del manejador global.
      next(mapScheduleErrorToHttp(err));
    }
  }
}
