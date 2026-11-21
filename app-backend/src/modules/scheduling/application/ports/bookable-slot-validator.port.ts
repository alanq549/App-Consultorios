import type { CivilDate } from "@/shared/time/zoned-datetime";
import type { TransactionContext } from "@/shared/types/transaction-context";

export interface BookableSlotInput {
  professionalProfileId: number;
  civilDate: CivilDate;
  appointmentDate: Date;
  timeZone: string;
  startMin: number;
  startsAt: Date;
  endsAt: Date;
}

/** Internal reservation validation. Unlike public availability, it runs in the caller's UoW. */
export interface BookableSlotValidator {
  validate(input: BookableSlotInput, tx: TransactionContext): Promise<void>;
}
