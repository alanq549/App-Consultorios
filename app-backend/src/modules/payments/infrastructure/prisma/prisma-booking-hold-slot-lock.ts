import type { BookingHoldSlotLockPort } from "../../application/ports/booking-hold-slot-lock.port";
import type { TransactionContext } from "@/shared/types/transaction-context";
import { lockProfessionalProfileForUpdate } from "@/shared/database/professional-profile-row-lock";
import { lockServiceRowForUpdate } from "@/shared/database/service-row-lock";

/**
 * Adquiere los bloqueos pesimistas compartidos con Scheduling y Appointments:
 * SELECT ... FOR UPDATE sobre ProfessionalProfile y Service.
 */
export class PrismaBookingHoldSlotLock implements BookingHoldSlotLockPort {
  async lockSlotForHold(
    professionalProfileId: number,
    serviceId: number,
    tx: TransactionContext,
  ): Promise<void> {
    await lockProfessionalProfileForUpdate(professionalProfileId, tx);
    await lockServiceRowForUpdate(serviceId, tx);
  }
}
