"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CancelAppointmentUseCase = void 0;
class CancelAppointmentUseCase {
    constructor(commands) {
        this.commands = commands;
    }
    execute(input) {
        return input.actor === "CLIENT"
            ? this.commands.cancelByClient(input.userId, input.appointmentId)
            : this.commands.cancelByProfessional(input.userId, input.appointmentId);
    }
}
exports.CancelAppointmentUseCase = CancelAppointmentUseCase;
