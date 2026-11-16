// src/modules/schedule/schedule.controller.ts
/// Controlador de compatibilidad del módulo `schedule` (legacy) sobre el contexto Scheduling.
///
/// No resuelve el perfil ni toca Prisma: delega en los casos de uso, pasando el `userId` autenticado
/// (el perfil se deriva de la sesión, nunca del `Schedule` objetivo). Los errores de dominio de
/// Scheduling se traducen al contrato HTTP con `mapScheduleErrorToHttp` (404 uniforme de ownership,
/// 409 de solapamiento/cobertura, 400 de rango inválido).
import { Request, Response, NextFunction } from "express";
import { ScheduleService } from "./schedule.service";
import { CreateScheduleSchema, UpdateScheduleSchema } from "./schedule.dto";
import { mapScheduleErrorToHttp } from "@/modules/scheduling/http/schedule-error-mapper";

export class ScheduleController {
  static async create(req: Request, res: Response, next: NextFunction) {
    try {
      const data = CreateScheduleSchema.parse(req.body);

      const schedule = await ScheduleService.create(req.user!.id, data);

      res.status(201).json(schedule);
    } catch (err) {
      next(mapScheduleErrorToHttp(err));
    }
  }

  static async listByProfessional(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const profileId = Number(req.params.profileId);
      const tenantId = res.locals.tenantId as number;

      const schedules = await ScheduleService.findByProfessional(
        profileId,
        tenantId,
      );

      // El profesional no pertenece al tenant seleccionado: respuesta uniforme de no encontrado.
      if (schedules === null) {
        return res.status(404).json({
          message: "Perfil profesional no encontrado",
        });
      }

      return res.json(schedules);
    } catch (err) {
      next(mapScheduleErrorToHttp(err));
    }
  }

  static async update(req: Request, res: Response, next: NextFunction) {
    try {
      const id = Number(req.params.id);
      const data = UpdateScheduleSchema.parse(req.body);

      const schedule = await ScheduleService.update(req.user!.id, id, data);

      res.json(schedule);
    } catch (err) {
      next(mapScheduleErrorToHttp(err));
    }
  }

  static async remove(req: Request, res: Response, next: NextFunction) {
    try {
      const id = Number(req.params.id);

      await ScheduleService.remove(req.user!.id, id);

      res.status(204).send();
    } catch (err) {
      next(mapScheduleErrorToHttp(err));
    }
  }
}
