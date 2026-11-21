"use strict";
/// ARCHIVO: src/modules/catalog/http/catalog-error-mapper.ts
/// Mapeador de errores de dominio de Catalog a AppError HTTP.
Object.defineProperty(exports, "__esModule", { value: true });
exports.mapCatalogErrorToHttp = mapCatalogErrorToHttp;
const AppError_1 = require("../../../src/shared/errors/AppError");
const catalog_errors_1 = require("../domain/catalog-errors");
function mapCatalogErrorToHttp(error) {
    if (error instanceof catalog_errors_1.SpecialtyNotFoundError) {
        return new AppError_1.AppError(error.message, 404);
    }
    if (error instanceof catalog_errors_1.ProfessionalProfileNotFoundError) {
        return new AppError_1.AppError(error.message, 404);
    }
    if (error instanceof catalog_errors_1.ProfessionalSpecialtyNotFoundError) {
        return new AppError_1.AppError(error.message, 404);
    }
    if (error instanceof catalog_errors_1.DuplicateSpecialtyError) {
        return new AppError_1.AppError(error.message, 409);
    }
    if (error instanceof catalog_errors_1.ProfessionalSpecialtyAlreadyExistsError) {
        return new AppError_1.AppError(error.message, 409);
    }
    if (error instanceof catalog_errors_1.MaxPendingSpecialtiesExceededError) {
        return new AppError_1.AppError(error.message, 400);
    }
    if (error instanceof catalog_errors_1.InvalidSpecialtyStatusError) {
        return new AppError_1.AppError(error.message, 400);
    }
    if (error instanceof catalog_errors_1.InvalidSpecialtyTransitionError) {
        return new AppError_1.AppError(error.message, 400);
    }
    if (error instanceof catalog_errors_1.SpecialtyInactiveError) {
        return new AppError_1.AppError(error.message, 400);
    }
    if (error instanceof catalog_errors_1.InvalidSpecialtyDataError) {
        return new AppError_1.AppError(error.message, 400);
    }
    if (error instanceof catalog_errors_1.UnauthorizedSpecialtyOperationError) {
        return new AppError_1.AppError(error.message, 403);
    }
    if (error instanceof catalog_errors_1.CatalogDomainError) {
        return new AppError_1.AppError(error.message, 400);
    }
    return error instanceof Error ? error : new Error(String(error));
}
