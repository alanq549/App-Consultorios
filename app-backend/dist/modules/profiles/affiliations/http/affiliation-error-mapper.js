"use strict";
/// ARCHIVO: src/modules/profiles/affiliations/http/affiliation-error-mapper.ts
/// Mapeador de errores de dominio de afiliaciones hacia respuestas HTTP consistentes.
Object.defineProperty(exports, "__esModule", { value: true });
exports.handleAffiliationError = handleAffiliationError;
const affiliation_errors_1 = require("../domain/affiliation-errors");
function handleAffiliationError(error, res, next) {
    if (error instanceof affiliation_errors_1.ProfessionalProfileNotFoundError) {
        return res.status(404).json({ message: error.message });
    }
    if (error instanceof affiliation_errors_1.AffiliationNotFoundError) {
        return res.status(404).json({ message: error.message });
    }
    if (error instanceof affiliation_errors_1.TenantNotActiveError) {
        return res.status(400).json({ message: error.message });
    }
    if (error instanceof affiliation_errors_1.DuplicateSocialLinkTypeError) {
        return res.status(400).json({ message: error.message });
    }
    if (error instanceof affiliation_errors_1.ReasonRequiredError) {
        return res.status(400).json({ message: error.message });
    }
    if (error instanceof affiliation_errors_1.SelfReviewForbiddenError) {
        return res.status(403).json({ message: error.message });
    }
    if (error instanceof affiliation_errors_1.UnauthorizedAffiliationActionError) {
        return res.status(403).json({ message: error.message });
    }
    if (error instanceof affiliation_errors_1.AffiliationAlreadyExistsError) {
        return res.status(409).json({ message: error.message });
    }
    if (error instanceof affiliation_errors_1.ObsoleteRevisionError) {
        return res.status(409).json({ message: error.message });
    }
    if (error instanceof affiliation_errors_1.InvalidAffiliationTransitionError) {
        return res.status(409).json({ message: error.message });
    }
    if (error instanceof affiliation_errors_1.InvalidRevisionTransitionError) {
        return res.status(409).json({ message: error.message });
    }
    return next(error);
}
