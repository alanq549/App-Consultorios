"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaUserConfigReader = void 0;
/// ARCHIVO: src/modules/profiles/infrastructure/prisma/prisma-user-config-reader.ts
const preferences_service_1 = require("@/modules/preferences/preferences.service");
class PrismaUserConfigReader {
    async getConfig(userId) {
        return preferences_service_1.PreferencesService.get(userId);
    }
}
exports.PrismaUserConfigReader = PrismaUserConfigReader;
