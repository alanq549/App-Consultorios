"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.UsersController = void 0;
const users_dto_1 = require("./users.dto");
const clientprofile_dto_1 = require("./clientprofile/clientprofile.dto");
const professionalprofile_dto_1 = require("./professionalprofile/professionalprofile.dto");
// Casos de uso de Identity (Fase 2)
const change_password_use_case_1 = require("../../src/modules/identity/application/use-cases/change-password.use-case");
const prisma_password_change_repository_1 = require("../../src/modules/identity/infrastructure/prisma/prisma-password-change-repository");
const change_email_use_case_1 = require("../../src/modules/identity/application/use-cases/change-email-use-case");
const prisma_user_account_repository_1 = require("../../src/modules/identity/infrastructure/prisma/prisma-user-account-repository");
const bcrypt_password_hasher_1 = require("../../src/modules/identity/infrastructure/bcrypt-password-hasher");
const nodemailer_verification_mailer_1 = require("../../src/modules/identity/infrastructure/mail/nodemailer-verification-mailer");
const prisma_change_email_repository_1 = require("../../src/modules/identity/infrastructure/prisma/prisma-change-email-repository");
// Casos de uso e infraestructura de Profiles (Fase 4)
const get_current_user_use_case_1 = require("../../src/modules/profiles/application/use-cases/get-current-user.use-case");
const update_client_profile_use_case_1 = require("../../src/modules/profiles/application/use-cases/update-client-profile.use-case");
const update_professional_profile_use_case_1 = require("../../src/modules/profiles/application/use-cases/update-professional-profile.use-case");
const node_fs_1 = __importDefault(require("node:fs"));
const upload_1 = require("../../src/core/storage/upload");
const update_avatar_use_case_1 = require("../../src/modules/profiles/application/use-cases/update-avatar.use-case");
const prisma_user_identity_reader_1 = require("../../src/modules/profiles/infrastructure/prisma/prisma-user-identity-reader");
const prisma_client_profile_repository_1 = require("../../src/modules/profiles/infrastructure/prisma/prisma-client-profile-repository");
const prisma_professional_profile_repository_1 = require("../../src/modules/profiles/infrastructure/prisma/prisma-professional-profile-repository");
const prisma_admin_profile_repository_1 = require("../../src/modules/profiles/infrastructure/prisma/prisma-admin-profile-repository");
const prisma_user_config_reader_1 = require("../../src/modules/profiles/infrastructure/prisma/prisma-user-config-reader");
const local_storage_adapter_1 = require("../../src/modules/profiles/infrastructure/storage/local-storage.adapter");
const profile_error_mapper_1 = require("../../src/modules/profiles/http/profile-error-mapper");
const safe_operational_error_code_1 = require("@/shared/observability/safe-operational-error-code");
// Errores de Dominio
const identity_errors_1 = require("../../src/modules/identity/domain/identity-errors");
const AppError_1 = require("../../src/shared/errors/AppError");
// Instancias de casos de uso de Identity
const changePasswordUseCase = new change_password_use_case_1.ChangePasswordUseCase(new prisma_user_account_repository_1.PrismaUserAccountRepository(), new bcrypt_password_hasher_1.BcryptPasswordHasher(), new prisma_password_change_repository_1.PrismaPasswordChangeRepository());
const changeEmailUseCase = new change_email_use_case_1.ChangeEmailUseCase(new prisma_user_account_repository_1.PrismaUserAccountRepository(), new bcrypt_password_hasher_1.BcryptPasswordHasher(), new prisma_change_email_repository_1.PrismaChangeEmailRepository(), new nodemailer_verification_mailer_1.NodemailerVerificationMailer());
// Instancias de casos de uso de Profiles (Fase 4)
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
class UsersController {
    static async me(req, res, next) {
        try {
            const data = await getCurrentUserUseCase.execute({
                userId: req.user.id,
                role: req.user.role,
            });
            return res.json(data);
        }
        catch (error) {
            return next((0, profile_error_mapper_1.mapProfileErrorToHttp)(error));
        }
    }
    static async changeEmail(req, res, next) {
        try {
            const { email, password } = users_dto_1.ChangeEmailDTO.parse(req.body);
            const result = await changeEmailUseCase.execute({
                userId: req.user.id,
                currentPassword: password,
                newEmail: email,
            });
            return res.status(200).json(result);
        }
        catch (error) {
            if (error instanceof identity_errors_1.InvalidCurrentPasswordError) {
                return next(new AppError_1.AppError(error.message, 400));
            }
            if (error instanceof identity_errors_1.EmailAlreadyInUseError) {
                return next(new AppError_1.AppError(error.message, 409));
            }
            if (error instanceof identity_errors_1.UserAccountNotFoundError) {
                return next(new AppError_1.AppError(error.message, 404));
            }
            return next(error);
        }
    }
    static async changePassword(req, res, next) {
        try {
            const { currentPassword, newPassword } = users_dto_1.ChangePasswordDTO.parse(req.body);
            const result = await changePasswordUseCase.execute({
                userId: req.user.id,
                currentPassword,
                newPassword,
            });
            return res.status(200).json(result);
        }
        catch (error) {
            if (error instanceof identity_errors_1.InvalidCurrentPasswordError) {
                return next(new AppError_1.AppError(error.message, 400));
            }
            if (error instanceof identity_errors_1.UserAccountNotFoundError) {
                return next(new AppError_1.AppError(error.message, 404));
            }
            return next(error);
        }
    }
    static async updateAvatar(req, res, next) {
        try {
            if (!req.file) {
                return res.status(400).json({ message: "No file uploaded" });
            }
            // Validar contenido real (magic bytes) y correspondencia con el MIME declarado
            const allowedImageMimes = [
                "image/png",
                "image/jpeg",
                "image/jpg",
                "image/webp",
            ];
            let detectedMime;
            try {
                if (req.file.path) {
                    detectedMime = await (0, upload_1.validateUploadedFileContent)(req.file.path, allowedImageMimes);
                }
                else if (req.file.buffer) {
                    const mime = (0, upload_1.validateFileMagicBytes)(req.file.buffer, allowedImageMimes);
                    if (!mime) {
                        throw new upload_1.InvalidFileContentError();
                    }
                    detectedMime = mime;
                }
                else {
                    return res.status(400).json({ message: "No file uploaded" });
                }
                // Comparar el MIME detectado con el MIME declarado normalizando alias (image/jpg -> image/jpeg)
                if ((0, upload_1.normalizeMimeType)(detectedMime) !== (0, upload_1.normalizeMimeType)(req.file.mimetype)) {
                    throw new upload_1.MimeTypeMismatchError();
                }
            }
            catch (err) {
                // Limpieza del archivo temporal en disco si existe
                if (req.file.path && node_fs_1.default.existsSync(req.file.path)) {
                    try {
                        await node_fs_1.default.promises.unlink(req.file.path);
                    }
                    catch (unlinkErr) {
                        console.error("[Profiles] temporary avatar cleanup failed", {
                            code: (0, safe_operational_error_code_1.safeOperationalErrorCode)(unlinkErr, "UNKNOWN_AVATAR_CLEANUP_ERROR"),
                        });
                    }
                }
                // Si es un error de formato o discrepancia de MIME, responder 400 Bad Request
                if (err instanceof upload_1.InvalidFileContentError ||
                    err instanceof upload_1.MimeTypeMismatchError) {
                    return res.status(400).json({ message: err.message });
                }
                // Si es un fallo operativo de filesystem (EIO, permisos, etc.), registrar y propagar como 500
                console.error("[Profiles] uploaded avatar validation failed", {
                    code: (0, safe_operational_error_code_1.safeOperationalErrorCode)(err, "UNKNOWN_AVATAR_VALIDATION_ERROR"),
                });
                return next(err);
            }
            const avatarPath = `/avatars/${req.file.filename}`;
            const updated = await updateAvatarUseCase.execute({
                userId: req.user.id,
                role: req.user.role,
                newAvatar: avatarPath,
            });
            return res.json({ avatar: updated.avatar });
        }
        catch (error) {
            return next((0, profile_error_mapper_1.mapProfileErrorToHttp)(error));
        }
    }
    static async updateProfile(req, res, next) {
        try {
            let profile;
            switch (req.user.role) {
                case "CLIENT": {
                    const data = clientprofile_dto_1.UpdateClientProfileSchema.parse(req.body);
                    profile = await updateClientProfileUseCase.execute(req.user.id, data);
                    break;
                }
                case "PROFESSIONAL": {
                    const data = professionalprofile_dto_1.UpdateProfessionalProfileSchema.parse(req.body);
                    profile = await updateProfessionalProfileUseCase.execute(req.user.id, {
                        name: data.name,
                        lastName: data.lastName,
                        phone: data.phone,
                    });
                    break;
                }
                default:
                    return next(new AppError_1.AppError("Rol no soportado", 400));
            }
            return res.json(profile);
        }
        catch (error) {
            return next((0, profile_error_mapper_1.mapProfileErrorToHttp)(error));
        }
    }
}
exports.UsersController = UsersController;
