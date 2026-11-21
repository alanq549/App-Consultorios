"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ProfessionalProfileService = void 0;
// src/modules/users/professionalprofile/professionalprofile.service.ts
const prisma_1 = __importDefault(require("../../../src/shared/database/prisma"));
const node_path_1 = __importDefault(require("node:path"));
const node_fs_1 = __importDefault(require("node:fs"));
const prisma_professional_profile_repository_1 = require("../../../src/modules/profiles/infrastructure/prisma/prisma-professional-profile-repository");
const update_professional_profile_use_case_1 = require("../../../src/modules/profiles/application/use-cases/update-professional-profile.use-case");
const set_professional_time_zone_use_case_1 = require("@/modules/profiles/application/use-cases/set-professional-time-zone.use-case");
const profile_errors_1 = require("../../../src/modules/profiles/domain/profile-errors");
const professionalProfileRepo = new prisma_professional_profile_repository_1.PrismaProfessionalProfileRepository();
const updateProfessionalProfileUseCase = new update_professional_profile_use_case_1.UpdateProfessionalProfileUseCase(professionalProfileRepo);
const setProfessionalTimeZoneUseCase = new set_professional_time_zone_use_case_1.SetProfessionalTimeZoneUseCase(professionalProfileRepo);
class ProfessionalProfileService {
    static async findByUserId(userId) {
        return prisma_1.default.professionalProfile.findUnique({
            where: { userId },
        });
    }
    /// actualizar perfil (delega en el caso de uso de perfiles)
    static async updateProfile(userId, data) {
        return updateProfessionalProfileUseCase.execute(userId, {
            name: data.name,
            lastName: data.lastName,
            phone: data.phone,
        });
    }
    /// Fijar/cambiar la zona horaria (flujo dedicado D0-9, solo titular PROFESSIONAL).
    static async setTimeZone(userId, data) {
        return setProfessionalTimeZoneUseCase.execute(userId, {
            timeZone: data.timeZone,
        });
    }
    //crear socialLInks
    static async createSocialLink(userId, data) {
        const profile = await prisma_1.default.professionalProfile.findUnique({
            where: { userId },
        });
        if (!profile) {
            throw new profile_errors_1.ProfessionalProfileNotFoundError("Profile no existe");
        }
        return prisma_1.default.socialLink.create({
            data: {
                ...data,
                profileId: profile.id,
            },
        });
    }
    // actualizar socialLinks :
    static async updateSocialLink(userId, socialLinkId, data) {
        const profile = await prisma_1.default.professionalProfile.findUnique({
            where: { userId },
        });
        if (!profile) {
            throw new profile_errors_1.ProfessionalProfileNotFoundError("Profile no existe");
        }
        const link = await prisma_1.default.socialLink.findUnique({
            where: { id: socialLinkId },
        });
        if (!link) {
            throw new profile_errors_1.SocialLinkNotFoundError("Social link no existe");
        }
        if (link.profileId !== profile.id) {
            throw new profile_errors_1.UnauthorizedProfileAccessError("No autorizado para modificar este enlace");
        }
        return prisma_1.default.socialLink.update({
            where: { id: socialLinkId },
            data,
        });
    }
    // Eliminar socialLinks:
    static async deleteSocialLink(userId, socialLinkId) {
        const profile = await prisma_1.default.professionalProfile.findUnique({
            where: { userId },
        });
        if (!profile) {
            throw new profile_errors_1.ProfessionalProfileNotFoundError("Profile no existe");
        }
        const link = await prisma_1.default.socialLink.findUnique({
            where: { id: socialLinkId },
        });
        if (!link) {
            throw new profile_errors_1.SocialLinkNotFoundError("Social link no existe");
        }
        if (link.profileId !== profile.id) {
            throw new profile_errors_1.UnauthorizedProfileAccessError("No autorizado para eliminar este enlace");
        }
        await prisma_1.default.socialLink.delete({
            where: { id: socialLinkId },
        });
        return { message: "Social link eliminada" };
    }
    static async createCertificate(userId, data) {
        const profile = await prisma_1.default.professionalProfile.findUnique({
            where: { userId },
        });
        if (!profile) {
            throw new profile_errors_1.ProfessionalProfileNotFoundError("Profile not found");
        }
        return prisma_1.default.certificate.create({
            data: {
                ...data,
                profileId: profile.id,
            },
        });
    }
    // Eliminar certificados :
    static async deleteCertificate(userId, certificateId) {
        const profile = await prisma_1.default.professionalProfile.findUnique({
            where: { userId },
        });
        if (!profile) {
            throw new profile_errors_1.ProfessionalProfileNotFoundError("Profile no existe");
        }
        const certificate = await prisma_1.default.certificate.findUnique({
            where: { id: certificateId },
        });
        if (!certificate) {
            throw new profile_errors_1.CertificateNotFoundError("Certificado no encontrado");
        }
        if (certificate.profileId !== profile.id) {
            throw new profile_errors_1.UnauthorizedProfileAccessError("No autorizado para eliminar este certificado");
        }
        await prisma_1.default.certificate.delete({
            where: { id: certificateId },
        });
        // Limpieza física del archivo en disco con reporte observable
        if (certificate.fileUrl) {
            const fileName = node_path_1.default.basename(certificate.fileUrl);
            const filePath = node_path_1.default.join(process.cwd(), "public", "certificates", fileName);
            if (node_fs_1.default.existsSync(filePath)) {
                try {
                    await node_fs_1.default.promises.unlink(filePath);
                }
                catch (unlinkErr) {
                    console.error("Fallo observable al eliminar físicamente archivo de certificado en disco:", {
                        certificateId,
                        fileUrl: certificate.fileUrl,
                        filePath,
                        error: unlinkErr,
                    });
                }
            }
        }
        return { message: "Certificado eliminado" };
    }
}
exports.ProfessionalProfileService = ProfessionalProfileService;
