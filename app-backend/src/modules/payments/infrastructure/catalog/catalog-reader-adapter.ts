import type {
  BookableServiceSnapshot,
  CatalogReaderPort,
} from "../../application/ports/catalog-reader.port";
import type { CatalogReader } from "@/modules/catalog";
import type { TransactionContext } from "@/shared/types/transaction-context";

export class CatalogReaderAdapter implements CatalogReaderPort {
  constructor(private readonly catalogReader: CatalogReader) {}

  async getBookableService(
    serviceId: number,
    professionalProfileId: number,
    tenantId: number,
    tx?: TransactionContext,
  ): Promise<BookableServiceSnapshot | null> {
    return this.catalogReader.getBookableService(
      serviceId,
      professionalProfileId,
      tenantId,
      tx,
    );
  }
}
