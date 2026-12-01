import type { TransactionContext } from "@/shared/types/transaction-context";

export interface ProfessionalHoldSnapshot {
  timeZone: string;
  name: string;
  lastName: string | null;
}

export interface ProfessionalTimeZoneReaderPort {
  getTimeZone(
    professionalProfileId: number,
    tx?: TransactionContext,
  ): Promise<string>;

  getProfessionalSnapshot?(
    professionalProfileId: number,
    tx?: TransactionContext,
  ): Promise<ProfessionalHoldSnapshot | null>;
}
