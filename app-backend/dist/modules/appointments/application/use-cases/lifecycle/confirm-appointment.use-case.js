"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ConfirmAppointmentUseCase = void 0;
class ConfirmAppointmentUseCase {
    constructor(commands) {
        this.commands = commands;
    }
    execute(input) {
        return this.commands.confirmByProfessional(input.professionalUserId, input.appointmentId);
    }
}
exports.ConfirmAppointmentUseCase = ConfirmAppointmentUseCase;
