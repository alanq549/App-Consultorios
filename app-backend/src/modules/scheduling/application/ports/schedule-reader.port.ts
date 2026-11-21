/// ARCHIVO: src/modules/scheduling/application/ports/schedule-reader.port.ts
/// Puerto de lectura de la agenda semanal (contexto Scheduling).
///
/// La consulta es **por perfil** (agenda global, D0-3), nunca por tenant: el aislamiento por
/// tenant se aplica antes, en el caso de uso, mediante la afiliación ACTIVE del profesional. Así
/// la persistencia permanece tenant-neutral y la capa de aplicación decide la visibilidad.

import type { WeeklyScheduleBlock } from "../../domain/schedule-block";
import type { TransactionContext } from "@/shared/types/transaction-context";

export interface ScheduleReader {
  /**
   * Lista los bloques activos de la agenda de un profesional, ordenados por día de la semana.
   *
   * @param profileId - Perfil profesional propietario de la agenda.
   * @returns Los bloques activos del perfil.
   */
  listActiveBlocks(profileId: number, tx?: TransactionContext): Promise<WeeklyScheduleBlock[]>;
}
