"use strict";
/// ARCHIVO: src/modules/scheduling/http/schedule.controller.ts
/// Controlador HTTP del CRUD de horarios y de la proyección pública de la agenda (contexto
/// Scheduling, Fase 6).
///
/// Recibe los casos de uso por inyección de dependencias y traduce los errores de dominio con
/// `mapScheduleErrorToHttp` (404 uniforme de ownership, 409 de solapamiento/cobertura, 400 de
/// entrada o rango inválido). No resuelve el perfil ni toca Prisma: los casos de uso derivan el
/// perfil del usuario autenticado.
Object.defineProperty(exports, "__esModule", { value: true });
exports.ScheduleController = void 0;
const schedule_dto_1 = require("../application/dto/schedule.dto");
const schedule_error_mapper_1 = require("./schedule-error-mapper");
class ScheduleController {
    constructor(deps) {
        this.deps = deps;
        this.create = async (req, res) => {
            try {
                const data = schedule_dto_1.CreateScheduleSchema.parse(req.body);
                const schedule = await this.deps.createScheduleUseCase.execute({
                    userId: req.user.id,
                    data,
                });
                res.status(201).json(schedule);
            }
            catch (err) {
                throw (0, schedule_error_mapper_1.mapScheduleErrorToHttp)(err);
            }
        };
        this.update = async (req, res) => {
            try {
                const scheduleId = Number(req.params.id);
                const data = schedule_dto_1.UpdateScheduleSchema.parse(req.body);
                const schedule = await this.deps.updateScheduleUseCase.execute({
                    userId: req.user.id,
                    scheduleId,
                    data,
                });
                res.json(schedule);
            }
            catch (err) {
                throw (0, schedule_error_mapper_1.mapScheduleErrorToHttp)(err);
            }
        };
        this.remove = async (req, res) => {
            try {
                const scheduleId = Number(req.params.id);
                await this.deps.deactivateScheduleUseCase.execute({
                    userId: req.user.id,
                    scheduleId,
                });
                res.status(204).send();
            }
            catch (err) {
                throw (0, schedule_error_mapper_1.mapScheduleErrorToHttp)(err);
            }
        };
        this.listByProfessional = async (req, res) => {
            try {
                const profileId = Number(req.params.profileId);
                const tenantId = res.locals.tenantId;
                const schedules = await this.deps.getPublicScheduleUseCase.execute(profileId, tenantId);
                // El profesional no pertenece al tenant seleccionado: respuesta uniforme de no encontrado.
                if (schedules === null) {
                    res.status(404).json({ message: "Perfil profesional no encontrado" });
                    return;
                }
                res.json(schedules);
            }
            catch (err) {
                throw (0, schedule_error_mapper_1.mapScheduleErrorToHttp)(err);
            }
        };
    }
}
exports.ScheduleController = ScheduleController;
