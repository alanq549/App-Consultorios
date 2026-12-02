/// ARCHIVO: src/modules/catalog/infrastructure/adapters/notifications-service.adapter.ts
/// Adaptador de eventos de Notifications hacia el contrato productor de Catalog.

import { CatalogNotificationPort } from "../../application/ports/catalog-notification.port";
import type { NotificationEventPublisherPort } from "@/modules/notifications/application/ports/notification-event-publisher.port";

export class NotificationsServiceAdapter implements CatalogNotificationPort {
  constructor(private readonly publisher: NotificationEventPublisherPort) {}

  async notifySpecialtyRequested(professionalId: number, tx: TransactionContext): Promise<void> {
    await this.publisher.notifySpecialtyRequested(professionalId, tx);
  }

  async notifySpecialtyApproved(professionalId: number, tx: TransactionContext): Promise<void> {
    await this.publisher.notifySpecialtyApproved(professionalId, tx);
  }

  async notifySpecialtyRejected(professionalId: number, tx: TransactionContext): Promise<void> {
    await this.publisher.notifySpecialtyRejected(professionalId, tx);
  }

  async notifyProfileSuspended(professionalId: number, tx: TransactionContext): Promise<void> {
    await this.publisher.notifyProfileSuspended(professionalId, tx);
  }
}

import type { TransactionContext } from "@/shared/types/transaction-context";
