"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ConfigService = void 0;
const preferences_service_1 = require("@/modules/preferences/preferences.service");
const notifications_service_1 = require("../../src/modules/notifications/notifications.service");
const prisma_1 = __importDefault(require("../../src/shared/database/prisma"));
const prisma_transaction_context_1 = require("../../src/shared/database/prisma-transaction-context");
/** Fachada de compatibilidad HTTP; Preferences y Notifications siguen siendo dueños de sus datos. */
class ConfigService {
    static getByUser(userId) { return preferences_service_1.PreferencesService.get(userId); }
    static async update(userId, data) {
        const { notificationsEnabled, ...preferences } = data;
        return prisma_1.default.$transaction(async (tx) => {
            const context = (0, prisma_transaction_context_1.createPrismaTransactionContext)(tx);
            const updated = await preferences_service_1.PreferencesService.update(userId, preferences, context);
            // Legacy false solo comunica opt-out. true no se interpreta como consentimiento.
            if (notificationsEnabled === false)
                await notifications_service_1.NotificationService.applyLegacyEmailOptOut(userId, context);
            return updated;
        });
    }
}
exports.ConfigService = ConfigService;
