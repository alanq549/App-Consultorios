import type { TransactionContext } from "@/shared/types/transaction-context";

export interface BookableServiceSnapshot {
  id: number;
  professionalProfileId: number;
  affiliationId: number;
  name: string;
  description: string;
  durationMin: number;
  price: string;
  currency: "MXN";
  specialtyId: number;
}

export interface CatalogReaderPort {
  getBookableService(
    serviceId: number,
    professionalProfileId: number,
    tenantId: number,
    tx?: TransactionContext,
  ): Promise<BookableServiceSnapshot | null>;
}
