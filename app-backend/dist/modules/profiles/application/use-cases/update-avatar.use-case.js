"use strict";
/// ARCHIVO: src/modules/profiles/application/use-cases/update-avatar.use-case.ts
/// Caso de uso: Actualizar avatar de usuario desacoplado de fs/path mediante StoragePort (Misión 5 - Fase 4).
Object.defineProperty(exports, "__esModule", { value: true });
exports.UpdateAvatarUseCase = void 0;
const safe_operational_error_code_1 = require("@/shared/observability/safe-operational-error-code");
const profile_errors_1 = require("../../domain/profile-errors");
class UpdateAvatarUseCase {
    constructor(clientProfileRepo, professionalProfileRepo, adminProfileRepo, storagePort) {
        this.clientProfileRepo = clientProfileRepo;
        this.professionalProfileRepo = professionalProfileRepo;
        this.adminProfileRepo = adminProfileRepo;
        this.storagePort = storagePort;
    }
    async execute(command) {
        const { userId, role, newAvatar } = command;
        let oldAvatar = null;
        try {
            switch (role) {
                case "CLIENT": {
                    const profile = await this.clientProfileRepo.findByUserId(userId);
                    if (!profile) {
                        throw new profile_errors_1.ClientProfileNotFoundError("Perfil de cliente no existe");
                    }
                    oldAvatar = profile.avatar;
                    await this.clientProfileRepo.updateAvatar(userId, newAvatar);
                    break;
                }
                case "PROFESSIONAL": {
                    const profile = await this.professionalProfileRepo.findByUserId(userId);
                    if (!profile) {
                        throw new profile_errors_1.ProfessionalProfileNotFoundError("Perfil profesional no existe");
                    }
                    oldAvatar = profile.avatar;
                    await this.professionalProfileRepo.updateAvatar(userId, newAvatar);
                    break;
                }
                case "ADMIN": {
                    const profile = await this.adminProfileRepo.findByUserId(userId);
                    if (!profile) {
                        throw new profile_errors_1.AdminProfileNotFoundError("Perfil admin no existe");
                    }
                    oldAvatar = profile.avatar;
                    await this.adminProfileRepo.updateAvatar(userId, newAvatar);
                    break;
                }
                default:
                    throw new profile_errors_1.UnsupportedRoleError("Rol no soportado");
            }
        }
        catch (error) {
            // Si la validación o persistencia falla, intentamos limpiar el nuevo archivo subido
            // para evitar huérfanos, preservando intacto el avatar anterior
            try {
                await this.storagePort.deleteFile(newAvatar);
            }
            catch (cleanupErr) {
                console.warn("[Profiles] avatar cleanup failed", {
                    code: (0, safe_operational_error_code_1.safeOperationalErrorCode)(cleanupErr, "UNKNOWN_AVATAR_CLEANUP_ERROR"),
                });
            }
            throw error;
        }
        // Limpieza del avatar anterior si existía y es distinto
        if (oldAvatar && oldAvatar !== newAvatar) {
            try {
                await this.storagePort.deleteFile(oldAvatar);
            }
            catch (err) {
                // Fallo de borrado en storage no debe revertir el avatar guardado exitosamente
                console.warn("[Profiles] previous avatar cleanup failed", {
                    code: (0, safe_operational_error_code_1.safeOperationalErrorCode)(err, "UNKNOWN_AVATAR_CLEANUP_ERROR"),
                });
            }
        }
        return { avatar: newAvatar };
    }
}
exports.UpdateAvatarUseCase = UpdateAvatarUseCase;
