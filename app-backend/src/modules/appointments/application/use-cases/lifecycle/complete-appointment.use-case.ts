import type { AppointmentLifecycleCommandPort } from "../../ports/appointment-lifecycle-command.port";

/** Runs the SYSTEM-owned due transitions (expired pending cancellation and completed confirmed appointments). */
export class CompleteAppointmentUseCase {
  constructor(private readonly commands: AppointmentLifecycleCommandPort) {}

  execute(now = new Date()): Promise<number> {
    return this.commands.processSystemTransitions(now);
  }
}
