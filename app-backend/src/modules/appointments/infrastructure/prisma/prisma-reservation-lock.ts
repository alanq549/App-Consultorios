import type { ReservationLockPort } from "../../application/ports/reservation-lock.port";
import type { TransactionContext } from "@/shared/types/transaction-context";
import { lockProfessionalProfileForUpdate } from "@/shared/database/professional-profile-row-lock";
import { lockServiceRowForUpdate } from "@/shared/database/service-row-lock";

/** Required serialization order: ProfessionalProfile, then Catalog Service. */
export class PrismaReservationLock implements ReservationLockPort {
  async lockForBooking(
    professionalProfileId: number,
    serviceId: number,
    tx: TransactionContext,
  ): Promise<void> {
    await lockProfessionalProfileForUpdate(professionalProfileId, tx);
    await lockServiceRowForUpdate(serviceId, tx);
  }
}
