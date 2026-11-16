/// ARCHIVO: src/modules/scheduling/application/use-cases/get-public-schedule.use-case.ts
/// Caso de uso: proyección pública de la agenda de un profesional en el tenant seleccionado.

import type { ActiveAffiliationChecker } from "@/modules/profiles/affiliations/application/ports/active-affiliation-checker";
import type { WeeklyScheduleBlock } from "../../domain/schedule-block";
import type { ScheduleReader } from "../ports/schedule-reader.port";

export class GetPublicScheduleUseCase {
  constructor(
    private readonly affiliations: ActiveAffiliationChecker,
    private readonly schedules: ScheduleReader,
  ) {}

  /**
   * Devuelve la agenda del profesional **solo** si mantiene una afiliación ACTIVE en el tenant
   * solicitado (D0-3). El tenant habilita la lectura; no crea, cambia ni clona la agenda.
   *
   * @param profileId - Perfil profesional cuya agenda se consulta.
   * @param tenantId - Tenant seleccionado en la petición.
   * @returns Los bloques activos, o `null` si el perfil no pertenece al tenant (el llamador
   *          responde 404 uniforme sin revelar la existencia del perfil).
   */
  async execute(
    profileId: number,
    tenantId: number,
  ): Promise<WeeklyScheduleBlock[] | null> {
    const isAffiliated = await this.affiliations.hasActiveAffiliation(
      profileId,
      tenantId,
    );

    if (!isAffiliated) {
      return null;
    }

    return this.schedules.listActiveBlocks(profileId);
  }
}
