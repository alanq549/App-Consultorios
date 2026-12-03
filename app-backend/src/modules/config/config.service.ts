import { PreferencesService } from "@/modules/preferences/preferences.service";
import { NotificationService } from "@/modules/notifications/notifications.service";
import prisma from "@/shared/database/prisma";
import { createPrismaTransactionContext } from "@/shared/database/prisma-transaction-context";
import { UpdateConfigInput } from "./config.dto";

/** Fachada de compatibilidad HTTP; Preferences y Notifications siguen siendo dueños de sus datos. */
export class ConfigService {
  static getByUser(userId: number) { return PreferencesService.get(userId); }
  static async update(userId: number, data: UpdateConfigInput) {
    const {notificationsEnabled, ...preferences} = data;
    return prisma.$transaction(async tx => {
      const context = createPrismaTransactionContext(tx);
      const updated = await PreferencesService.update(userId, preferences, context);
      // Legacy false solo comunica opt-out. true no se interpreta como consentimiento.
      if (notificationsEnabled === false) await NotificationService.applyLegacyEmailOptOut(userId, context);
      return updated;
    });
  }
}
