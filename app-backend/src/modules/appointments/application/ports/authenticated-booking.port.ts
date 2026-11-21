import type { CreateAppointmentDTO, AppointmentResponseDTO } from "../../appointments.dto";
import type { TransactionContext } from "@/shared/types/transaction-context";

export interface AuthenticatedBookingPort {
  book(input: {
    clientProfileId: number;
    tenantId: number;
    data: CreateAppointmentDTO;
    tx: TransactionContext;
  }): Promise<AppointmentResponseDTO | null>;
}
