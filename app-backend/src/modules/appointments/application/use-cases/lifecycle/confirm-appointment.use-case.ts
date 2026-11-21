import type { AppointmentResponseDTO } from "../../../appointments.dto";
import type { AppointmentLifecycleCommandPort } from "../../ports/appointment-lifecycle-command.port";

export class ConfirmAppointmentUseCase {
  constructor(private readonly commands: AppointmentLifecycleCommandPort) {}

  execute(input: { professionalUserId: number; appointmentId: number }): Promise<AppointmentResponseDTO> {
    return this.commands.confirmByProfessional(input.professionalUserId, input.appointmentId);
  }
}
