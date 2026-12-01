import type { TransactionContext } from "@/shared/types/transaction-context";

/**
 * Adquiere los bloqueos pesimistas compartidos con Scheduling y Appointments:
 * SELECT ... FOR UPDATE sobre ProfessionalProfile y sobre Service.
 * Garantiza que la reserva temporal, mutaciones de agenda y reservas regulares
 * se sincronicen sobre la misma transacción serializada.
 */
export interface BookingHoldSlotLockPort {
  lockSlotForHold(
    professionalProfileId: number,
    serviceId: number,
    tx: TransactionContext,
  ): Promise<void>;
}
