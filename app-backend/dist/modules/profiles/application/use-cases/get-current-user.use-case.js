"use strict";
/// ARCHIVO: src/modules/profiles/application/use-cases/get-current-user.use-case.ts
/// Caso de uso: Obtener el perfil y configuración del usuario autenticado (Misión 1 - Fase 4).
Object.defineProperty(exports, "__esModule", { value: true });
exports.GetCurrentUserUseCase = void 0;
const profile_errors_1 = require("../../domain/profile-errors");
class GetCurrentUserUseCase {
    constructor(identityReader, clientProfileRepo, professionalProfileRepo, adminProfileRepo, configReader) {
        this.identityReader = identityReader;
        this.clientProfileRepo = clientProfileRepo;
        this.professionalProfileRepo = professionalProfileRepo;
        this.adminProfileRepo = adminProfileRepo;
        this.configReader = configReader;
    }
    async execute(command) {
        const { userId, role } = command;
        const user = await this.identityReader.findById(userId);
        if (!user) {
            throw new profile_errors_1.UserProfileNotFoundError("Usuario no existe");
        }
        const config = await this.configReader.getConfig(userId);
        let profile;
        switch (role) {
            case "CLIENT": {
                const clientProfile = await this.clientProfileRepo.findByUserId(userId);
                if (!clientProfile) {
                    throw new profile_errors_1.ClientProfileNotFoundError("Perfil de cliente no existe");
                }
                profile = clientProfile;
                break;
            }
            case "PROFESSIONAL": {
                const professionalProfile = await this.professionalProfileRepo.findByUserId(userId);
                if (!professionalProfile) {
                    throw new profile_errors_1.ProfessionalProfileNotFoundError("Perfil profesional no existe");
                }
                profile = professionalProfile;
                break;
            }
            case "ADMIN": {
                const adminProfile = await this.adminProfileRepo.findByUserId(userId);
                if (!adminProfile) {
                    throw new profile_errors_1.AdminProfileNotFoundError("Perfil admin no existe");
                }
                profile = adminProfile;
                break;
            }
            default:
                throw new profile_errors_1.UnsupportedRoleError("Rol no soportado");
        }
        return {
            role,
            email: user.email,
            isVerified: user.isVerified,
            profile,
            config,
        };
    }
}
exports.GetCurrentUserUseCase = GetCurrentUserUseCase;
