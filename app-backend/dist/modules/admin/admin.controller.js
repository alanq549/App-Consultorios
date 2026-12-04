"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AdminController = void 0;
const prisma_professional_profile_repository_1 = require("../../src/modules/profiles/infrastructure/prisma/prisma-professional-profile-repository");
const prisma_catalog_specialty_checker_1 = require("../../src/modules/profiles/infrastructure/prisma/prisma-catalog-specialty-checker");
const review_professional_profile_use_case_1 = require("../../src/modules/profiles/application/use-cases/review-professional-profile.use-case");
const set_professional_status_use_case_1 = require("../../src/modules/profiles/application/use-cases/set-professional-status.use-case");
const get_pending_profiles_use_case_1 = require("../../src/modules/profiles/application/use-cases/get-pending-profiles.use-case");
const get_all_profiles_use_case_1 = require("../../src/modules/profiles/application/use-cases/get-all-profiles.use-case");
const profile_errors_1 = require("../../src/modules/profiles/domain/profile-errors");
const safe_operational_error_code_1 = require("@/shared/observability/safe-operational-error-code");
const professionalProfileRepo = new prisma_professional_profile_repository_1.PrismaProfessionalProfileRepository();
const specialtyChecker = new prisma_catalog_specialty_checker_1.PrismaCatalogSpecialtyChecker();
let notificationPublisher;
const notificationAdapter = {
    notifyProfileApproved: (userId, tx) => notificationPublisher?.notifyProfileApproved(userId, tx) ?? Promise.reject(new Error("Notifications publisher not configured")),
    notifyProfileRejected: (userId, tx) => notificationPublisher?.notifyProfileRejected(userId, tx) ?? Promise.reject(new Error("Notifications publisher not configured")),
    notifyProfileSuspended: (userId, tx) => notificationPublisher?.notifyProfileSuspended(userId, tx) ?? Promise.reject(new Error("Notifications publisher not configured")),
};
const reviewProfessionalProfileUseCase = new review_professional_profile_use_case_1.ReviewProfessionalProfileUseCase(professionalProfileRepo, specialtyChecker, notificationAdapter);
const setProfessionalStatusUseCase = new set_professional_status_use_case_1.SetProfessionalStatusUseCase(professionalProfileRepo, specialtyChecker, notificationAdapter);
const getPendingProfilesUseCase = new get_pending_profiles_use_case_1.GetPendingProfilesUseCase(professionalProfileRepo);
const getAllProfilesUseCase = new get_all_profiles_use_case_1.GetAllProfilesUseCase(professionalProfileRepo);
class AdminController {
    static injectNotificationPublisher(publisher) {
        notificationPublisher = publisher;
    }
    static async reviewProfessionalProfile(req, res) {
        try {
            const profileId = Number(req.params.profileId);
            const { status } = req.body;
            if (!["APPROVED", "REJECTED"].includes(status)) {
                return res.status(400).json({
                    message: "Status inválido",
                });
            }
            const result = await reviewProfessionalProfileUseCase.execute({
                profileId,
                status,
            });
            return res.json({
                message: "Perfil revisado correctamente",
                profile: result,
            });
        }
        catch (error) {
            if (error instanceof profile_errors_1.InvalidProfileStatusTransitionError ||
                error instanceof profile_errors_1.ProfileMissingSpecialtyError) {
                return res.status(400).json({
                    message: error.message,
                });
            }
            if (error instanceof profile_errors_1.ProfileNotFoundError) {
                return res.status(404).json({
                    message: error.message,
                });
            }
            return res.status(500).json({
                message: "Error al revisar perfil",
                error: (0, safe_operational_error_code_1.safeOperationalErrorCode)(error, "UNKNOWN_PROFILE_REVIEW_ERROR"),
            });
        }
    }
    static async getPendingProfiles(req, res) {
        try {
            const profiles = await getPendingProfilesUseCase.execute();
            return res.json(profiles);
        }
        catch (error) {
            return res.status(500).json({
                message: "Error al obtener perfiles pendientes",
                error: (0, safe_operational_error_code_1.safeOperationalErrorCode)(error, "UNKNOWN_PROFILE_READ_ERROR"),
            });
        }
    }
    static async getAllProfiles(req, res) {
        try {
            const profiles = await getAllProfilesUseCase.execute();
            return res.json(profiles);
        }
        catch (error) {
            return res.status(500).json({
                message: "Error al obtener perfiles",
                error: (0, safe_operational_error_code_1.safeOperationalErrorCode)(error, "UNKNOWN_PROFILE_READ_ERROR"),
            });
        }
    }
    static async setProfileStatus(req, res) {
        try {
            const profileId = Number(req.params.profileId);
            const { status } = req.body;
            if (!["APPROVED", "SUSPENDED"].includes(status)) {
                return res.status(400).json({
                    message: "Status inválido",
                });
            }
            const result = await setProfessionalStatusUseCase.execute({
                profileId,
                status,
            });
            return res.json({
                message: "Estado del perfil actualizado correctamente",
                profile: result,
            });
        }
        catch (error) {
            if (error instanceof profile_errors_1.InvalidProfileStatusTransitionError ||
                error instanceof profile_errors_1.ProfileMissingSpecialtyError) {
                return res.status(400).json({
                    message: error.message,
                });
            }
            if (error instanceof profile_errors_1.ProfileNotFoundError) {
                return res.status(404).json({
                    message: error.message,
                });
            }
            return res.status(500).json({
                message: "Error al actualizar estado del perfil",
                error: (0, safe_operational_error_code_1.safeOperationalErrorCode)(error, "UNKNOWN_PROFILE_STATUS_ERROR"),
            });
        }
    }
}
exports.AdminController = AdminController;
