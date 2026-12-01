import type { TransactionContext } from "@/shared/types/transaction-context";
import type { BookingHoldSlot } from "../../domain/payment-types";

/**
 * Valida que el slot solicitado no tenga citas activas que se solapen y se encuentre
 * dentro del horario activo del profesional.
 */
export interface BookingHoldSlotValidatorPort {
  validateSlot(slot: BookingHoldSlot, tx: TransactionContext): Promise<void>;
}
