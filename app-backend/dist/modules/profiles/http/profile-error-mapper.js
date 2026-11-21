"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.mapProfileErrorToHttp = mapProfileErrorToHttp;
/// ARCHIVO: src/modules/profiles/http/profile-error-mapper.ts
const AppError_1 = require("../../../src/shared/errors/AppError");
const profile_errors_1 = require("../domain/profile-errors");
function mapProfileErrorToHttp(error) {
    if (error instanceof profile_errors_1.UserProfileNotFoundError) {
        return new AppError_1.AppError(error.message, 404);
    }
    if (error instanceof profile_errors_1.ProfileNotFoundError) {
        return new AppError_1.AppError(error.message, 404);
    }
    if (error instanceof profile_errors_1.CertificateNotFoundError) {
        return new AppError_1.AppError(error.message, 404);
    }
    if (error instanceof profile_errors_1.SocialLinkNotFoundError) {
        return new AppError_1.AppError(error.message, 404);
    }
    if (error instanceof profile_errors_1.UnauthorizedProfileAccessError) {
        return new AppError_1.AppError(error.message, 403);
    }
    if (error instanceof profile_errors_1.InvalidProfileDataError) {
        return new AppError_1.AppError(error.message, 400);
    }
    if (error instanceof profile_errors_1.InvalidProfileStatusTransitionError) {
        return new AppError_1.AppError(error.message, 400);
    }
    if (error instanceof profile_errors_1.ProfileMissingSpecialtyError) {
        return new AppError_1.AppError(error.message, 400);
    }
    if (error instanceof profile_errors_1.UnsupportedRoleError) {
        return new AppError_1.AppError(error.message, 400);
    }
    // No se puede cambiar la zona con citas activas: conflicto de estado, no entrada inválida (D0-9).
    if (error instanceof profile_errors_1.ProfessionalTimeZoneLockedError) {
        return new AppError_1.AppError(error.message, 409);
    }
    if (error instanceof profile_errors_1.InvalidProfessionalTimeZoneError) {
        return new AppError_1.AppError(error.message, 400);
    }
    if (error instanceof profile_errors_1.ProfileDomainError) {
        return new AppError_1.AppError(error.message, 400);
    }
    return error instanceof Error ? error : new Error(String(error));
}
