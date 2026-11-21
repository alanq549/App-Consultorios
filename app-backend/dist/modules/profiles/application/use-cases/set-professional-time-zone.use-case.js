"use strict";
/// ARCHIVO: src/modules/profiles/application/use-cases/set-professional-time-zone.use-case.ts
/// Caso de uso dedicado para fijar/cambiar la zona horaria del profesional (Fase 6, Misión 1 / D0-9).
///
/// Coordinación transaccional `lock → consulta de citas activas → update`:
/// 1. Valida que el identificador sea IANA real (sin asumir zona del host ni default).
/// 2. Localiza el perfil del titular y adquiere el row lock compartido de `ProfessionalProfile`
///    (`FOR UPDATE`) como primera operación de la transacción, antes de leer estado (D0-9).
/// 3. Cuenta las citas activas (`PENDING`/`CONFIRMED`) con `endsAt > now`: si existe alguna, aborta
///    SIN escribir, porque el cambio reinterpretaría reservas ya creadas (D0-8).
/// 4. Solo entonces actualiza la zona horaria.
///
/// El flujo es exclusivo del titular `PROFESSIONAL`; la autorización por rol se aplica en la ruta.
Object.defineProperty(exports, "__esModule", { value: true });
exports.SetProfessionalTimeZoneUseCase = void 0;
const prisma_transaction_context_1 = require("../../../../src/shared/database/prisma-transaction-context");
const professional_profile_row_lock_1 = require("@/shared/database/professional-profile-row-lock");
const zoned_datetime_1 = require("@/shared/time/zoned-datetime");
const profile_errors_1 = require("../../domain/profile-errors");
class SetProfessionalTimeZoneUseCase {
    constructor(repo, runner = new prisma_transaction_context_1.PrismaTransactionRunner()) {
        this.repo = repo;
        this.runner = runner;
    }
    async execute(userId, input) {
        if (!(0, zoned_datetime_1.isValidTimeZone)(input.timeZone)) {
            throw new profile_errors_1.InvalidProfessionalTimeZoneError();
        }
        return this.runner.run(async (tx) => {
            const profileId = await this.repo.findProfileIdByUserId(userId, tx);
            if (profileId === null) {
                throw new profile_errors_1.ProfessionalProfileNotFoundError("Perfil profesional no existe");
            }
            // Lock al inicio de la transacción, antes de leer el estado que se va a validar.
            await (0, professional_profile_row_lock_1.lockProfessionalProfileForUpdate)(profileId, tx);
            // Primero, las citas activas que no pueden datarse: el fallback UTC solo es válido sobre
            // filas canónicas, de modo que no se puede afirmar que sean pasadas (P2). Se bloquea el
            // cambio hasta su resolución manual.
            const unresolvedAppointments = await this.repo.countUnresolvedActiveAppointments(profileId, tx);
            if (unresolvedAppointments > 0) {
                throw new profile_errors_1.UnresolvedActiveAppointmentsError();
            }
            const activeAppointments = await this.repo.countActiveAppointmentsEndingAfter(profileId, new Date(), tx);
            if (activeAppointments > 0) {
                throw new profile_errors_1.ProfessionalTimeZoneLockedError();
            }
            const updated = await this.repo.setTimeZone(profileId, input.timeZone, tx);
            return { timeZone: updated.timeZone };
        });
    }
}
exports.SetProfessionalTimeZoneUseCase = SetProfessionalTimeZoneUseCase;
