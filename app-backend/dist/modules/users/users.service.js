"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.UsersService = void 0;
const prisma_user_identity_reader_1 = require("../../src/modules/profiles/infrastructure/prisma/prisma-user-identity-reader");
const prisma_client_profile_repository_1 = require("../../src/modules/profiles/infrastructure/prisma/prisma-client-profile-repository");
const prisma_professional_profile_repository_1 = require("../../src/modules/profiles/infrastructure/prisma/prisma-professional-profile-repository");
const prisma_admin_profile_repository_1 = require("../../src/modules/profiles/infrastructure/prisma/prisma-admin-profile-repository");
const prisma_user_config_reader_1 = require("../../src/modules/profiles/infrastructure/prisma/prisma-user-config-reader");
const local_storage_adapter_1 = require("../../src/modules/profiles/infrastructure/storage/local-storage.adapter");
const get_current_user_use_case_1 = require("../../src/modules/profiles/application/use-cases/get-current-user.use-case");
const update_client_profile_use_case_1 = require("../../src/modules/profiles/application/use-cases/update-client-profile.use-case");
const update_professional_profile_use_case_1 = require("../../src/modules/profiles/application/use-cases/update-professional-profile.use-case");
const update_avatar_use_case_1 = require("../../src/modules/profiles/application/use-cases/update-avatar.use-case");
const identityReader = new prisma_user_identity_reader_1.PrismaUserIdentityReader();
const clientProfileRepo = new prisma_client_profile_repository_1.PrismaClientProfileRepository();
const professionalProfileRepo = new prisma_professional_profile_repository_1.PrismaProfessionalProfileRepository();
const adminProfileRepo = new prisma_admin_profile_repository_1.PrismaAdminProfileRepository();
const configReader = new prisma_user_config_reader_1.PrismaUserConfigReader();
const storageAdapter = new local_storage_adapter_1.LocalStorageAdapter();
const getCurrentUserUseCase = new get_current_user_use_case_1.GetCurrentUserUseCase(identityReader, clientProfileRepo, professionalProfileRepo, adminProfileRepo, configReader);
const updateClientProfileUseCase = new update_client_profile_use_case_1.UpdateClientProfileUseCase(clientProfileRepo);
const updateProfessionalProfileUseCase = new update_professional_profile_use_case_1.UpdateProfessionalProfileUseCase(professionalProfileRepo);
const updateAvatarUseCase = new update_avatar_use_case_1.UpdateAvatarUseCase(clientProfileRepo, professionalProfileRepo, adminProfileRepo, storageAdapter);
/**
 * @deprecated Fachada legacy de compatibilidad. Los endpoints y consumidores deben invocar
 * directamente los Casos de Uso del módulo `profiles` (`GetCurrentUserUseCase`,
 * `UpdateClientProfileUseCase`, `UpdateProfessionalProfileUseCase`, `UpdateAvatarUseCase`).
 */
class UsersService {
    static async me(userId, role) {
        return getCurrentUserUseCase.execute({ userId, role });
    }
    static async updateAvatar(userId, role, newAvatar) {
        return updateAvatarUseCase.execute({ userId, role, newAvatar });
    }
    static async updateProfile(userId, role, data) {
        if (role === "CLIENT") {
            return updateClientProfileUseCase.execute(userId, data);
        }
        if (role === "PROFESSIONAL") {
            return updateProfessionalProfileUseCase.execute(userId, data);
        }
        throw new Error("Rol no soportado");
    }
}
exports.UsersService = UsersService;
