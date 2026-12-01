import type { TransactionContext } from "@/shared/types/transaction-context";
import type { BookingHold } from "../../domain/booking-hold";

export interface BookingHoldAppointmentCreatorPort {
  /**
   * Crea la cita (`Appointment`) dentro de la misma transacción del consumo del hold,
   * copiando los snapshots comerciales y temporales autoritativos del hold.
   */
  createFromConsumedHold(
    hold: BookingHold,
    tx: TransactionContext,
  ): Promise<{ appointmentId: number }>;
}
