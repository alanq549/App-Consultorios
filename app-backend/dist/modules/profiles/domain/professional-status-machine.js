"use strict";
/// ARCHIVO: src/modules/profiles/domain/professional-status-machine.ts
/// Máquina de estados de dominio para el ciclo de vida de verificación global de ProfessionalProfile (Fase 4 - D4).
Object.defineProperty(exports, "__esModule", { value: true });
exports.ProfessionalStatusMachine = void 0;
const profile_errors_1 = require("./profile-errors");
class ProfessionalStatusMachine {
    /**
     * Valida si la transición de estado es válida según las reglas de negocio de D4.
     * Si el estado actual es igual al nuevo, no requiere validación de transición (idempotente).
     */
    static validateTransition(currentStatus, nextStatus, approvedSpecialtiesCount) {
        if (currentStatus === nextStatus) {
            return;
        }
        const allowed = this.ALLOWED_TRANSITIONS[currentStatus];
        if (!allowed || !allowed.includes(nextStatus)) {
            throw new profile_errors_1.InvalidProfileStatusTransitionError(currentStatus, nextStatus);
        }
        if (nextStatus === "APPROVED" && approvedSpecialtiesCount <= 0) {
            throw new profile_errors_1.ProfileMissingSpecialtyError();
        }
    }
    /**
     * Determina si una transición es válida sin lanzar excepciones.
     */
    static canTransition(currentStatus, nextStatus) {
        if (currentStatus === nextStatus)
            return true;
        const allowed = this.ALLOWED_TRANSITIONS[currentStatus];
        return !!allowed && allowed.includes(nextStatus);
    }
}
exports.ProfessionalStatusMachine = ProfessionalStatusMachine;
ProfessionalStatusMachine.ALLOWED_TRANSITIONS = {
    PENDING: ["APPROVED", "REJECTED"],
    APPROVED: ["SUSPENDED"],
    SUSPENDED: ["APPROVED"],
    REJECTED: [],
};
