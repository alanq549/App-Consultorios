"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ProfessionalProfileController = void 0;
const node_fs_1 = __importDefault(require("node:fs"));
const professionalprofile_service_1 = require("./professionalprofile.service");
const professionalprofile_dto_1 = require("./professionalprofile.dto");
const prisma_professional_profile_repository_1 = require("../../../src/modules/profiles/infrastructure/prisma/prisma-professional-profile-repository");
const get_public_professional_profile_use_case_1 = require("../../../src/modules/profiles/application/use-cases/get-public-professional-profile.use-case");
const list_public_professional_profiles_use_case_1 = require("../../../src/modules/profiles/application/use-cases/list-public-professional-profiles.use-case");
const get_certificate_file_use_case_1 = require("../../../src/modules/profiles/application/use-cases/get-certificate-file.use-case");
const prisma_certificate_file_reader_1 = require("@/modules/profiles/infrastructure/prisma/prisma-certificate-file-reader");
const local_certificate_file_storage_adapter_1 = require("@/modules/profiles/infrastructure/storage/local-certificate-file-storage.adapter");
const profile_error_mapper_1 = require("../../../src/modules/profiles/http/profile-error-mapper");
const safe_operational_error_code_1 = require("@/shared/observability/safe-operational-error-code");
const upload_1 = require("../../../src/core/storage/upload");
const professionalProfileRepo = new prisma_professional_profile_repository_1.PrismaProfessionalProfileRepository();
const getPublicProfessionalProfileUseCase = new get_public_professional_profile_use_case_1.GetPublicProfessionalProfileUseCase(professionalProfileRepo);
const listPublicProfessionalProfilesUseCase = new list_public_professional_profiles_use_case_1.ListPublicProfessionalProfilesUseCase(professionalProfileRepo);
const getCertificateFileUseCase = new get_certificate_file_use_case_1.GetCertificateFileUseCase(new prisma_certificate_file_reader_1.PrismaCertificateFileReader(), new local_certificate_file_storage_adapter_1.LocalCertificateFileStorageAdapter());
class ProfessionalProfileController {
    // obtener perfil profesional público por ID
    static async getPublic(req, res, next) {
        try {
            const { id } = professionalprofile_dto_1.GetProfessionalProfileParamsSchema.parse(req.params);
            const profile = await getPublicProfessionalProfileUseCase.execute(Number(id), res.locals.tenantId);
            if (!profile) {
                return res.status(404).json({
                    message: "Perfil profesional no encontrado",
                });
            }
            return res.json(profile);
        }
        catch (err) {
            next((0, profile_error_mapper_1.mapProfileErrorToHttp)(err));
        }
    }
    static async getAllPublic(req, res, next) {
        try {
            const profiles = await listPublicProfessionalProfilesUseCase.execute(res.locals.tenantId);
            return res.json(profiles);
        }
        catch (err) {
            next((0, profile_error_mapper_1.mapProfileErrorToHttp)(err));
        }
    }
    // Crear socialLinks
    static async createSocialLink(req, res, next) {
        try {
            const data = professionalprofile_dto_1.CreateSocialLinkSchema.parse(req.body);
            const socialLink = await professionalprofile_service_1.ProfessionalProfileService.createSocialLink(req.user.id, data);
            res.status(201).json(socialLink);
        }
        catch (err) {
            next(err);
        }
    }
    // Fijar/cambiar la zona horaria del titular (flujo dedicado D0-9)
    static async setTimeZone(req, res, next) {
        try {
            const data = professionalprofile_dto_1.SetProfessionalTimeZoneSchema.parse(req.body);
            const result = await professionalprofile_service_1.ProfessionalProfileService.setTimeZone(req.user.id, data);
            return res.json(result);
        }
        catch (err) {
            next((0, profile_error_mapper_1.mapProfileErrorToHttp)(err));
        }
    }
    // Actualizar socialLinks
    static async updateSocialLink(req, res, next) {
        try {
            const { id } = professionalprofile_dto_1.SocialLinkParamsSchema.parse(req.params);
            const data = professionalprofile_dto_1.UpdateSocialLinkSchema.parse(req.body);
            const socialLink = await professionalprofile_service_1.ProfessionalProfileService.updateSocialLink(req.user.id, Number(id), data);
            res.json(socialLink);
        }
        catch (err) {
            next(err);
        }
    }
    // Eliminar socialLinks:
    static async deleteSocialLink(req, res, next) {
        try {
            const { id } = professionalprofile_dto_1.SocialLinkParamsSchema.parse(req.params);
            const result = await professionalprofile_service_1.ProfessionalProfileService.deleteSocialLink(req.user.id, Number(id));
            res.json(result);
        }
        catch (err) {
            next(err);
        }
    }
    // Subir certificado (autenticado y con rol profesional)
    static async uploadCertificate(req, res, next) {
        try {
            const file = req.file;
            if (!file) {
                return res.status(400).json({ message: "Archivo requerido" });
            }
            const allowedCertificateMimes = [
                "image/png",
                "image/jpeg",
                "image/jpg",
                "image/webp",
                "application/pdf",
            ];
            if (file.path) {
                try {
                    const detectedMime = await (0, upload_1.validateUploadedFileContent)(file.path, allowedCertificateMimes);
                    if ((0, upload_1.normalizeMimeType)(detectedMime) !== (0, upload_1.normalizeMimeType)(file.mimetype)) {
                        throw new upload_1.MimeTypeMismatchError();
                    }
                }
                catch (err) {
                    if (node_fs_1.default.existsSync(file.path)) {
                        try {
                            await node_fs_1.default.promises.unlink(file.path);
                        }
                        catch (unlinkErr) {
                            console.error("[Profiles] temporary certificate cleanup failed", {
                                code: (0, safe_operational_error_code_1.safeOperationalErrorCode)(unlinkErr, "UNKNOWN_CERTIFICATE_CLEANUP_ERROR"),
                            });
                        }
                    }
                    if (err instanceof upload_1.InvalidFileContentError ||
                        err instanceof upload_1.MimeTypeMismatchError) {
                        return res.status(400).json({ message: err.message });
                    }
                    console.error("[Profiles] certificate content validation failed", {
                        code: (0, safe_operational_error_code_1.safeOperationalErrorCode)(err, "UNKNOWN_CERTIFICATE_VALIDATION_ERROR"),
                    });
                    return next(err);
                }
            }
            let data;
            try {
                data = professionalprofile_dto_1.CreateCertificateSchema.parse(req.body);
            }
            catch (parseErr) {
                if (file.path && node_fs_1.default.existsSync(file.path)) {
                    try {
                        await node_fs_1.default.promises.unlink(file.path);
                    }
                    catch (unlinkErr) {
                        console.error("[Profiles] temporary certificate cleanup failed", {
                            code: (0, safe_operational_error_code_1.safeOperationalErrorCode)(unlinkErr, "UNKNOWN_CERTIFICATE_CLEANUP_ERROR"),
                        });
                    }
                }
                throw parseErr;
            }
            let certificate;
            try {
                certificate = await professionalprofile_service_1.ProfessionalProfileService.createCertificate(req.user.id, {
                    ...data,
                    fileUrl: `/certificates/${file.filename}`,
                });
            }
            catch (persistErr) {
                if (file.path && node_fs_1.default.existsSync(file.path)) {
                    try {
                        await node_fs_1.default.promises.unlink(file.path);
                    }
                    catch (unlinkErr) {
                        console.error("[Profiles] temporary certificate cleanup failed", {
                            code: (0, safe_operational_error_code_1.safeOperationalErrorCode)(unlinkErr, "UNKNOWN_CERTIFICATE_CLEANUP_ERROR"),
                        });
                    }
                }
                throw persistErr;
            }
            res.json(certificate);
        }
        catch (err) {
            next((0, profile_error_mapper_1.mapProfileErrorToHttp)(err));
        }
    }
    // Eliminar certificado:
    static async deleteCertificate(req, res, next) {
        try {
            const { id } = professionalprofile_dto_1.SocialLinkParamsSchema.parse(req.params);
            const result = await professionalprofile_service_1.ProfessionalProfileService.deleteCertificate(req.user.id, Number(id));
            res.json(result);
        }
        catch (err) {
            next((0, profile_error_mapper_1.mapProfileErrorToHttp)(err));
        }
    }
    // Descargar certificado de forma autenticada y verificando propiedad (Fase 4 D6)
    static async downloadCertificate(req, res, next) {
        try {
            const { id } = professionalprofile_dto_1.SocialLinkParamsSchema.parse(req.params);
            const { filePath, fileName } = await getCertificateFileUseCase.execute(req.user.id, Number(id));
            res.download(filePath, fileName);
        }
        catch (err) {
            next((0, profile_error_mapper_1.mapProfileErrorToHttp)(err));
        }
    }
}
exports.ProfessionalProfileController = ProfessionalProfileController;
