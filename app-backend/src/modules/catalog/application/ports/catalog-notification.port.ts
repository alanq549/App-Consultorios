/// ARCHIVO: src/modules/catalog/application/ports/catalog-notification.port.ts
import type { TransactionContext } from "@/shared/types/transaction-context";

/// Puerto para emisión de notificaciones post-commit de Catalog.

export interface CatalogNotificationPort {
  notifySpecialtyRequested(professionalId: number, tx: TransactionContext): Promise<void>;
  notifySpecialtyApproved(professionalId: number, tx: TransactionContext): Promise<void>;
  notifySpecialtyRejected(professionalId: number, tx: TransactionContext): Promise<void>;
  notifyProfileSuspended(professionalId: number, tx: TransactionContext): Promise<void>;
}

