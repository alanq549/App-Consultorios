"use strict";
/// ARCHIVO: src/modules/scheduling/application/use-cases/update-schedule.use-case.ts
/// Caso de uso: actualizar un bloque de agenda del profesional titular (Fase 6, Misión 3).
///
/// Coordinación transaccional `lock → leer → validar → escribir` (D0-9):
/// 1. En la transacción, resuelve el perfil del titular y adquiere el row lock compartido de
///    `ProfessionalProfile` (`FOR UPDATE`) como primera operación (no se descubre al dueño por el ID).
/// 2. Con el lock tomado, carga el bloque con `where: { id, profileId }`; si no coincide con el
///    titular, se trata como inexistente (404 uniforme).
/// 3. Valida el rango resultante y rechaza solapamientos con los demás bloques activos.
/// 4. Verifica que **ninguna** cita activa futura quede fuera de la agenda resultante (D0-6).
/// 5. Persiste el cambio bajo el mismo lock.
Object.defineProperty(exports, "__esModule", { value: true });
exports.UpdateScheduleUseCase = void 0;
const prisma_transaction_context_1 = require("../../../../src/shared/database/prisma-transaction-context");
const professional_profile_row_lock_1 = require("@/shared/database/professional-profile-row-lock");
const schedule_policy_1 = require("../../domain/schedule-policy");
const scheduling_errors_1 = require("../../domain/scheduling-errors");
const schedule_coverage_1 = require("../schedule-coverage");
class UpdateScheduleUseCase {
    constructor(profiles, schedules, appointments, runner = new prisma_transaction_context_1.PrismaTransactionRunner()) {
        this.profiles = profiles;
        this.schedules = schedules;
        this.appointments = appointments;
        this.runner = runner;
    }
    async execute(input) {
        const { userId, scheduleId, data } = input;
        return this.runner.run(async (tx) => {
            const profileId = await this.profiles.findProfileIdByUserId(userId, tx);
            if (profileId === null) {
                throw new scheduling_errors_1.ScheduleOwnerNotFoundError();
            }
            // Lock del perfil ANTES de leer el bloque y las citas (D0-9).
            await (0, professional_profile_row_lock_1.lockProfessionalProfileForUpdate)(profileId, tx);
            const schedule = await this.schedules.findOwnedById(scheduleId, profileId, tx);
            if (!schedule) {
                throw new scheduling_errors_1.ScheduleNotFoundError();
            }
            const newStart = data.startMin ?? schedule.startMin;
            const newEnd = data.endMin ?? schedule.endMin;
            const isActive = data.isActive ?? schedule.isActive;
            (0, schedule_policy_1.assertValidBlockRange)(newStart, newEnd);
            const active = await this.schedules.listActiveByProfile(profileId, tx);
            const others = active
                .filter((block) => block.id !== scheduleId)
                .map((block) => ({
                dayOfWeek: block.dayOfWeek,
                startMin: block.startMin,
                endMin: block.endMin,
            }));
            if (isActive &&
                (0, schedule_policy_1.overlapsAnyBlock)(others, schedule.dayOfWeek, newStart, newEnd)) {
                throw new scheduling_errors_1.ScheduleOverlapError();
            }
            /// Agenda resultante: los demás bloques activos y, si sigue activo, este bloque con su nuevo
            /// rango. Sobre ella se evalúa la cobertura de las citas activas futuras.
            const resulting = isActive
                ? [
                    ...others,
                    { dayOfWeek: schedule.dayOfWeek, startMin: newStart, endMin: newEnd },
                ]
                : others;
            await (0, schedule_coverage_1.assertAppointmentsRemainCovered)(profileId, resulting, this.appointments, new Date(), tx);
            return this.schedules.update(scheduleId, data, tx);
        });
    }
}
exports.UpdateScheduleUseCase = UpdateScheduleUseCase;
