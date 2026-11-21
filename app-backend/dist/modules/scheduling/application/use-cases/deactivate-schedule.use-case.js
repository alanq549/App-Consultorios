"use strict";
/// ARCHIVO: src/modules/scheduling/application/use-cases/deactivate-schedule.use-case.ts
/// Caso de uso: desactivar (soft delete) un bloque de agenda del profesional titular (Fase 6, Misión 3).
///
/// Coordinación transaccional `lock → leer → validar → escribir` (D0-9):
/// 1. En la transacción, resuelve el perfil del titular y adquiere el row lock compartido de
///    `ProfessionalProfile` (`FOR UPDATE`) como primera operación.
/// 2. Con el lock tomado, carga el bloque con `where: { id, profileId }` (404 uniforme si no es suyo).
/// 3. Verifica que **ninguna** cita activa futura quede fuera de la agenda resultante (D0-6).
/// 4. Marca el bloque como inactivo bajo el mismo lock (nunca lo elimina físicamente ni cancela citas).
Object.defineProperty(exports, "__esModule", { value: true });
exports.DeactivateScheduleUseCase = void 0;
const prisma_transaction_context_1 = require("../../../../src/shared/database/prisma-transaction-context");
const professional_profile_row_lock_1 = require("@/shared/database/professional-profile-row-lock");
const scheduling_errors_1 = require("../../domain/scheduling-errors");
const schedule_coverage_1 = require("../schedule-coverage");
class DeactivateScheduleUseCase {
    constructor(profiles, schedules, appointments, runner = new prisma_transaction_context_1.PrismaTransactionRunner()) {
        this.profiles = profiles;
        this.schedules = schedules;
        this.appointments = appointments;
        this.runner = runner;
    }
    async execute(input) {
        const { userId, scheduleId } = input;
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
            const active = await this.schedules.listActiveByProfile(profileId, tx);
            const resulting = active
                .filter((block) => block.id !== scheduleId)
                .map((block) => ({
                dayOfWeek: block.dayOfWeek,
                startMin: block.startMin,
                endMin: block.endMin,
            }));
            await (0, schedule_coverage_1.assertAppointmentsRemainCovered)(profileId, resulting, this.appointments, new Date(), tx);
            return this.schedules.deactivate(scheduleId, tx);
        });
    }
}
exports.DeactivateScheduleUseCase = DeactivateScheduleUseCase;
