import type { TransactionContext } from "@/shared/types/transaction-context";

/** Serializes reservations against profile/agenda and Catalog mutations, in that order. */
export interface ReservationLockPort {
  lockForBooking(
    professionalProfileId: number,
    serviceId: number,
    tx: TransactionContext,
  ): Promise<void>;
}
