/// ARCHIVO: src/modules/profiles/infrastructure/prisma/prisma-user-config-reader.ts
import { PreferencesService } from "@/modules/preferences/preferences.service";
import { UserConfigReader } from "../../application/ports/user-config-reader.port";

export class PrismaUserConfigReader implements UserConfigReader {
  async getConfig(userId: number): Promise<unknown> {
    return PreferencesService.get(userId);
  }
}

