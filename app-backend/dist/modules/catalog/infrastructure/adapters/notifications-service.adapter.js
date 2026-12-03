"use strict";
/// ARCHIVO: src/modules/catalog/infrastructure/adapters/notifications-service.adapter.ts
/// Adaptador de eventos de Notifications hacia el contrato productor de Catalog.
Object.defineProperty(exports, "__esModule", { value: true });
exports.NotificationsServiceAdapter = void 0;
class NotificationsServiceAdapter {
    constructor(publisher) {
        this.publisher = publisher;
    }
    async notifySpecialtyRequested(professionalId) {
        await this.publisher.notifySpecialtyRequested(professionalId);
    }
    async notifySpecialtyApproved(professionalId) {
        await this.publisher.notifySpecialtyApproved(professionalId);
    }
    async notifySpecialtyRejected(professionalId) {
        await this.publisher.notifySpecialtyRejected(professionalId);
    }
    async notifyProfileSuspended(professionalId) {
        await this.publisher.notifyProfileSuspended(professionalId);
    }
}
exports.NotificationsServiceAdapter = NotificationsServiceAdapter;
