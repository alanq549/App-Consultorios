import type { AppointmentResponseDTO } from "../../../appointments.dto";
import type { AppointmentLifecycleCommandPort } from "../../ports/appointment-lifecycle-command.port";

export class CancelAppointmentUseCase {
  constructor(private readonly commands: AppointmentLifecycleCommandPort) {}

  execute(input: { actor: "CLIENT"; userId: number; appointmentId: number } | { actor: "PROFESSIONAL"; userId: number; appointmentId: number }): Promise<AppointmentResponseDTO> {
    return input.actor === "CLIENT"
      ? this.commands.cancelByClient(input.userId, input.appointmentId)
      : this.commands.cancelByProfessional(input.userId, input.appointmentId);
  }
}
