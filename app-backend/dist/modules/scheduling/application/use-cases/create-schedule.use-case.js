"use strict";
/// ARCHIVO: src/modules/scheduling/application/use-cases/create-schedule.use-case.ts
/// Caso de uso: crear un bloque de agenda del profesional titular (Fase 6, Misión 3).
///
/// Coordinación transaccional `lock → leer → validar → escribir` (D0-9):
/// 1. Valida el rango antes de abrir la transacción (fail-fast; no gasta conexión en payloads inválidos).
/// 2. Dentro de la transacción, resuelve el perfil del titular (no el de un `Schedule`) y adquiere el
///    row lock compartido de `ProfessionalProfile` (`FOR UPDATE`) como primera operación.
/// 3. Con el lock tomado, lee los bloques activos y rechaza cualquier solapamiento.
/// 4. Crea el bloque bajo el mismo lock, de modo que dos altas concurrentes del mismo perfil no
///    puedan insertar solapamientos.
Object.defineProperty(exports, "__esModule", { value: true });
exports.CreateScheduleUseCase = void 0;
const prisma_transaction_context_1 = require("../../../../src/shared/database/prisma-transaction-context");
const professional_profile_row_lock_1 = require("@/shared/database/professional-profile-row-lock");
const schedule_policy_1 = require("../../domain/schedule-policy");
const scheduling_errors_1 = require("../../domain/scheduling-errors");
class CreateScheduleUseCase {
    constructor(profiles, schedules, runner = new prisma_transaction_context_1.PrismaTransactionRunner()) {
        this.profiles = profiles;
        this.schedules = schedules;
        this.runner = runner;
    }
    async execute(input) {
        const { userId, data } = input;
        /// Validación pura previa (D0-2/D0-7).
        (0, schedule_policy_1.assertValidIsoWeekday)(data.dayOfWeek);
        (0, schedule_policy_1.assertValidBlockRange)(data.startMin, data.endMin);
        return this.runner.run(async (tx) => {
            const profileId = await this.profiles.findProfileIdByUserId(userId, tx);
            if (profileId === null) {
                throw new scheduling_errors_1.ScheduleOwnerNotFoundError();
            }
            // Lock del perfil ANTES de leer los bloques: serializa con reservas y demás mutaciones (D0-9).
            await (0, professional_profile_row_lock_1.lockProfessionalProfileForUpdate)(profileId, tx);
            const active = await this.schedules.listActiveByProfile(profileId, tx);
            if ((0, schedule_policy_1.overlapsAnyBlock)(active, data.dayOfWeek, data.startMin, data.endMin)) {
                throw new scheduling_errors_1.ScheduleOverlapError();
            }
            return this.schedules.create(profileId, data, tx);
        });
    }
}
exports.CreateScheduleUseCase = CreateScheduleUseCase;
