"use strict";
/// ARCHIVO: src/modules/scheduling/application/use-cases/get-public-schedule.use-case.ts
/// Caso de uso: proyección pública de la agenda de un profesional en el tenant seleccionado.
Object.defineProperty(exports, "__esModule", { value: true });
exports.GetPublicScheduleUseCase = void 0;
class GetPublicScheduleUseCase {
    constructor(affiliations, schedules) {
        this.affiliations = affiliations;
        this.schedules = schedules;
    }
    /**
     * Devuelve la agenda del profesional **solo** si mantiene una afiliación ACTIVE en el tenant
     * solicitado (D0-3). El tenant habilita la lectura; no crea, cambia ni clona la agenda.
     *
     * @param profileId - Perfil profesional cuya agenda se consulta.
     * @param tenantId - Tenant seleccionado en la petición.
     * @returns Los bloques activos, o `null` si el perfil no pertenece al tenant (el llamador
     *          responde 404 uniforme sin revelar la existencia del perfil).
     */
    async execute(profileId, tenantId) {
        const isAffiliated = await this.affiliations.hasActiveAffiliation(profileId, tenantId);
        if (!isAffiliated) {
            return null;
        }
        return this.schedules.listActiveBlocks(profileId);
    }
}
exports.GetPublicScheduleUseCase = GetPublicScheduleUseCase;
