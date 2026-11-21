"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ClientProfileService = void 0;
// src/modules/users/clientprofile/clientprofile.service.ts
const prisma_client_profile_repository_1 = require("../../../src/modules/profiles/infrastructure/prisma/prisma-client-profile-repository");
const get_client_profile_use_case_1 = require("../../../src/modules/profiles/application/use-cases/get-client-profile.use-case");
const update_client_profile_use_case_1 = require("../../../src/modules/profiles/application/use-cases/update-client-profile.use-case");
const clientProfileRepo = new prisma_client_profile_repository_1.PrismaClientProfileRepository();
const getClientProfileUseCase = new get_client_profile_use_case_1.GetClientProfileUseCase(clientProfileRepo);
const updateClientProfileUseCase = new update_client_profile_use_case_1.UpdateClientProfileUseCase(clientProfileRepo);
/**
 * @deprecated Fachada legacy de compatibilidad. Utilizar `GetClientProfileUseCase`,
 * `UpdateClientProfileUseCase` o `PrismaClientProfileRepository`.
 */
class ClientProfileService {
    static async findByUserId(userId) {
        return clientProfileRepo.findByUserId(userId);
    }
    // obtener el perfil del cliente
    static async me(userId) {
        return getClientProfileUseCase.execute(userId);
    }
    // actualizar el perfil del cliente
    static async updateProfile(userId, data) {
        return updateClientProfileUseCase.execute(userId, data);
    }
}
exports.ClientProfileService = ClientProfileService;
