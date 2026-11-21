"use strict";
/// ARCHIVO: src/modules/specialty/ProfessionalSpecialty/ProfessionalSpecialty.Service.ts
/// Facade de compatibilidad temporal hacia Catalog (Misión 2 - Fase 5).
/// Delega la lógica de negocio a los casos de uso correspondientes de Catalog.
Object.defineProperty(exports, "__esModule", { value: true });
exports.ProfessionalSpecialtyService = void 0;
const app_wiring_1 = require("../../../app.wiring");
class ProfessionalSpecialtyService {
    static async requestSpecialty(professionalId, specialtyId) {
        return app_wiring_1.catalogContainer.useCases.requestProfessionalSpecialtyUseCase.execute({
            professionalId,
            specialtyId,
        });
    }
    static async setSpecialtyStatus(professionalId, specialtyId, newStatus) {
        return app_wiring_1.catalogContainer.useCases.reviewProfessionalSpecialtyUseCase.execute({
            professionalId,
            specialtyId,
            status: newStatus,
        });
    }
}
exports.ProfessionalSpecialtyService = ProfessionalSpecialtyService;
