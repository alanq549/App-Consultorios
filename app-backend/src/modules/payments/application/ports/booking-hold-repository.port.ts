import type { TransactionContext } from "@/shared/types/transaction-context";
import { BookingHold } from "../../domain/booking-hold";
import { BookingHoldStatus } from "../../domain/payment-types";

export interface UpdateHoldStatusCasInput {
  holdId: string;
  expectedStatus: BookingHoldStatus;
  expectedVersion: number;
  newStatus: BookingHoldStatus;
  releasedAt?: Date | null;
  consumedAt?: Date | null;
  commandId: string;
  reasonCode: string;
}

export interface BookingHoldRepositoryPort {
  saveHold(hold: BookingHold, tx?: TransactionContext): Promise<void>;

  findHoldById(id: string, tx?: TransactionContext): Promise<BookingHold | null>;

  findHoldByIdempotencyKey(
    params: { tenantId?: number | null; idempotencyKey: string },
    tx?: TransactionContext,
  ): Promise<BookingHold | null>;

  findActiveHoldForSlot(
    params: {
      professionalProfileId: number;
      startsAt: Date;
      endsAt: Date;
      excludeHoldId?: string;
    },
    tx?: TransactionContext,
  ): Promise<BookingHold | null>;

  updateHoldStatusWithCas(
    input: UpdateHoldStatusCasInput,
    tx?: TransactionContext,
  ): Promise<boolean>;
}
