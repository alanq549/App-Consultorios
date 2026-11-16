/// ARCHIVO: src/modules/scheduling/http/schedule.controller.ts
/// Controlador HTTP del CRUD de horarios y de la proyección pública de la agenda (contexto
/// Scheduling, Fase 6).
///
/// Recibe los casos de uso por inyección de dependencias y traduce los errores de dominio con
/// `mapScheduleErrorToHttp` (404 uniforme de ownership, 409 de solapamiento/cobertura, 400 de
/// entrada o rango inválido). No resuelve el perfil ni toca Prisma: los casos de uso derivan el
/// perfil del usuario autenticado.

import { Request, Response } from "express";
import {
  CreateScheduleSchema,
  UpdateScheduleSchema,
} from "../application/dto/schedule.dto";
import { GetPublicScheduleUseCase } from "../application/use-cases/get-public-schedule.use-case";
import { CreateScheduleUseCase } from "../application/use-cases/create-schedule.use-case";
import { UpdateScheduleUseCase } from "../application/use-cases/update-schedule.use-case";
import { DeactivateScheduleUseCase } from "../application/use-cases/deactivate-schedule.use-case";
import { mapScheduleErrorToHttp } from "./schedule-error-mapper";

export interface ScheduleControllerDependencies {
  getPublicScheduleUseCase: GetPublicScheduleUseCase;
  createScheduleUseCase: CreateScheduleUseCase;
  updateScheduleUseCase: UpdateScheduleUseCase;
  deactivateScheduleUseCase: DeactivateScheduleUseCase;
}

export class ScheduleController {
  constructor(private readonly deps: ScheduleControllerDependencies) {}

  create = async (req: Request, res: Response): Promise<void> => {
    try {
      const data = CreateScheduleSchema.parse(req.body);
      const schedule = await this.deps.createScheduleUseCase.execute({
        userId: req.user!.id,
        data,
      });
      res.status(201).json(schedule);
    } catch (err) {
      throw mapScheduleErrorToHttp(err);
    }
  };

  update = async (req: Request, res: Response): Promise<void> => {
    try {
      const scheduleId = Number(req.params.id);
      const data = UpdateScheduleSchema.parse(req.body);
      const schedule = await this.deps.updateScheduleUseCase.execute({
        userId: req.user!.id,
        scheduleId,
        data,
      });
      res.json(schedule);
    } catch (err) {
      throw mapScheduleErrorToHttp(err);
    }
  };

  remove = async (req: Request, res: Response): Promise<void> => {
    try {
      const scheduleId = Number(req.params.id);
      await this.deps.deactivateScheduleUseCase.execute({
        userId: req.user!.id,
        scheduleId,
      });
      res.status(204).send();
    } catch (err) {
      throw mapScheduleErrorToHttp(err);
    }
  };

  listByProfessional = async (req: Request, res: Response): Promise<void> => {
    try {
      const profileId = Number(req.params.profileId);
      const tenantId = res.locals.tenantId as number;

      const schedules = await this.deps.getPublicScheduleUseCase.execute(
        profileId,
        tenantId,
      );

      // El profesional no pertenece al tenant seleccionado: respuesta uniforme de no encontrado.
      if (schedules === null) {
        res.status(404).json({ message: "Perfil profesional no encontrado" });
        return;
      }

      res.json(schedules);
    } catch (err) {
      throw mapScheduleErrorToHttp(err);
    }
  };
}
