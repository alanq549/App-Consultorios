"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PlatformRetentionAuthorization = void 0;
const guest_retention_1 = require("@/modules/appointments/domain/guest-retention");
class PlatformRetentionAuthorization {
    constructor(config = {}) {
        this.holdAllowedUsers = new Set(config.holdAllowedUserIds ?? []);
        this.retryAllowedUsers = new Set(config.retryAllowedUserIds ?? []);
        // Cargar capacidades desde variables de entorno si existen (ej. GUEST_RETENTION_HOLD_USER_IDS="1,2,3")
        if (process.env.GUEST_RETENTION_HOLD_USER_IDS) {
            process.env.GUEST_RETENTION_HOLD_USER_IDS.split(",")
                .map((s) => Number(s.trim()))
                .filter((n) => Number.isInteger(n) && n > 0)
                .forEach((id) => this.holdAllowedUsers.add(id));
        }
        if (process.env.GUEST_RETENTION_RETRY_USER_IDS) {
            process.env.GUEST_RETENTION_RETRY_USER_IDS.split(",")
                .map((s) => Number(s.trim()))
                .filter((n) => Number.isInteger(n) && n > 0)
                .forEach((id) => this.retryAllowedUsers.add(id));
        }
    }
    async canHoldOrRelease(actorUserId) {
        // Rechazo estricto: no se asume por rol ADMIN ni OWNER
        return this.holdAllowedUsers.has(actorUserId);
    }
    async canRetryRetention(actorUserId) {
        // Rechazo estricto: no se asume por rol ADMIN ni OWNER
        return this.retryAllowedUsers.has(actorUserId);
    }
    grantCapability(userId, capability) {
        if (capability === guest_retention_1.GUEST_RETENTION_CAPABILITIES.HOLD) {
            this.holdAllowedUsers.add(userId);
        }
        else if (capability === guest_retention_1.GUEST_RETENTION_CAPABILITIES.RETRY) {
            this.retryAllowedUsers.add(userId);
        }
    }
    revokeCapability(userId, capability) {
        if (capability === guest_retention_1.GUEST_RETENTION_CAPABILITIES.HOLD) {
            this.holdAllowedUsers.delete(userId);
        }
        else if (capability === guest_retention_1.GUEST_RETENTION_CAPABILITIES.RETRY) {
            this.retryAllowedUsers.delete(userId);
        }
    }
}
exports.PlatformRetentionAuthorization = PlatformRetentionAuthorization;
