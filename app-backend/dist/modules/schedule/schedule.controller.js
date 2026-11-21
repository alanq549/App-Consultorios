"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ScheduleController = void 0;
const prisma_1 = __importDefault(require("../../src/shared/database/prisma"));
const schedule_service_1 = require("./schedule.service");
const schedule_dto_1 = require("./schedule.dto");
class ScheduleController {
    static async create(req, res, next) {
        try {
            const professionalProfile = await prisma_1.default.professionalProfile.findUnique({
                where: { userId: req.user.id },
            });
            if (!professionalProfile) {
                throw new Error("Perfil profesional no existe");
            }
            const data = schedule_dto_1.CreateScheduleSchema.parse(req.body);
            const schedule = await schedule_service_1.ScheduleService.create(professionalProfile.id, data);
            res.status(201).json(schedule);
        }
        catch (err) {
            next(err);
        }
    }
    static async listByProfessional(req, res, next) {
        try {
            const profileId = Number(req.params.profileId);
            const tenantId = res.locals.tenantId;
            const schedules = await schedule_service_1.ScheduleService.findByProfessional(profileId, tenantId);
            // El profesional no pertenece al tenant seleccionado: respuesta uniforme de no encontrado.
            if (schedules === null) {
                return res.status(404).json({
                    message: "Perfil profesional no encontrado",
                });
            }
            return res.json(schedules);
        }
        catch (err) {
            next(err);
        }
    }
    static async update(req, res, next) {
        try {
            const id = Number(req.params.id);
            const professionalProfile = await prisma_1.default.professionalProfile.findUnique({
                where: { userId: req.user.id },
            });
            if (!professionalProfile) {
                throw new Error("Perfil profesional no existe");
            }
            const data = schedule_dto_1.UpdateScheduleSchema.parse(req.body);
            const schedule = await schedule_service_1.ScheduleService.update(id, professionalProfile.id, data);
            res.json(schedule);
        }
        catch (err) {
            next(err);
        }
    }
    static async remove(req, res, next) {
        try {
            const id = Number(req.params.id);
            const professionalProfile = await prisma_1.default.professionalProfile.findUnique({
                where: { userId: req.user.id },
            });
            if (!professionalProfile) {
                throw new Error("Perfil profesional no existe");
            }
            await schedule_service_1.ScheduleService.remove(id, professionalProfile.id);
            res.status(204).send();
        }
        catch (err) {
            next(err);
        }
    }
}
exports.ScheduleController = ScheduleController;
