"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AdminProfileService = void 0;
// src/modules/users/adminprofile/adminprofile.service.ts
const prisma_admin_profile_repository_1 = require("../../../src/modules/profiles/infrastructure/prisma/prisma-admin-profile-repository");
const profile_errors_1 = require("../../../src/modules/profiles/domain/profile-errors");
const adminRepo = new prisma_admin_profile_repository_1.PrismaAdminProfileRepository();
/**
 * @deprecated Fachada legacy de compatibilidad. Utilizar `PrismaAdminProfileRepository`
 * o los casos de uso correspondientes del módulo `profiles`.
 */
class AdminProfileService {
    static async findByUserId(userId) {
        return adminRepo.findByUserId(userId);
    }
    static async me(userId) {
        const profile = await adminRepo.findByUserId(userId);
        if (!profile) {
            throw new profile_errors_1.AdminProfileNotFoundError("Perfil admin no existe");
        }
        return profile;
    }
    static async updateProfile(userId, data) {
        if (data.avatar) {
            await adminRepo.updateAvatar(userId, data.avatar);
        }
        return adminRepo.findByUserId(userId);
    }
}
exports.AdminProfileService = AdminProfileService;
