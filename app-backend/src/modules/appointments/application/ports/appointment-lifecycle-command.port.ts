import type { AppointmentResponseDTO } from "../../appointments.dto";

export interface AppointmentLifecycleCommandPort {
  confirmByProfessional(professionalUserId: number, appointmentId: number): Promise<AppointmentResponseDTO>;
  cancelByProfessional(professionalUserId: number, appointmentId: number): Promise<AppointmentResponseDTO>;
  cancelByClient(clientUserId: number, appointmentId: number): Promise<AppointmentResponseDTO>;
  processSystemTransitions(now: Date): Promise<number>;
}
