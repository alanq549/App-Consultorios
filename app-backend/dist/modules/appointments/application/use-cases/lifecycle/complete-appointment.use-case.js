"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CompleteAppointmentUseCase = void 0;
/** Runs the SYSTEM-owned due transitions (expired pending cancellation and completed confirmed appointments). */
class CompleteAppointmentUseCase {
    constructor(commands) {
        this.commands = commands;
    }
    execute(now = new Date()) {
        return this.commands.processSystemTransitions(now);
    }
}
exports.CompleteAppointmentUseCase = CompleteAppointmentUseCase;
