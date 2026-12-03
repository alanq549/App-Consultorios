"use strict";
/// ARCHIVO: src/modules/catalog/infrastructure/adapters/notifications-service.adapter.ts
/// Adaptador de eventos de Notifications hacia el contrato productor de Catalog.
Object.defineProperty(exports, "__esModule", { value: true });
exports.NotificationsServiceAdapter = void 0;
class NotificationsServiceAdapter {
    constructor(publisher) {
        this.publisher = publisher;
    }
    async notifySpecialtyRequested(professionalId, tx) {
        await this.publisher.notifySpecialtyRequested(professionalId, tx);
    }
    async notifySpecialtyApproved(professionalId, tx) {
        await this.publisher.notifySpecialtyApproved(professionalId, tx);
    }
    async notifySpecialtyRejected(professionalId, tx) {
        await this.publisher.notifySpecialtyRejected(professionalId, tx);
    }
    async notifyProfileSuspended(professionalId, tx) {
        await this.publisher.notifyProfileSuspended(professionalId, tx);
    }
}
exports.NotificationsServiceAdapter = NotificationsServiceAdapter;
