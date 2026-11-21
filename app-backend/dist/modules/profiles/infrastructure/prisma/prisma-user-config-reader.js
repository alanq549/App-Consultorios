"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaUserConfigReader = void 0;
/// ARCHIVO: src/modules/profiles/infrastructure/prisma/prisma-user-config-reader.ts
const config_service_1 = require("../../../../src/modules/config/config.service");
class PrismaUserConfigReader {
    async getConfig(userId) {
        return config_service_1.ConfigService.getByUser(userId);
    }
}
exports.PrismaUserConfigReader = PrismaUserConfigReader;
