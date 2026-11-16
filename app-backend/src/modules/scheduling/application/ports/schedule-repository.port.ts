/// ARCHIVO: src/modules/scheduling/application/ports/schedule-repository.port.ts
/// Puerto transaccional de gestión de bloques de agenda (contexto Scheduling, Fase 6 Misión 3).
///
/// Todas las operaciones exigen un `TransactionContext` activo: el CRUD de horarios se ejecuta bajo
/// el mismo lock de perfil (`lockProfessionalProfileForUpdate`) que las reservas y las mutaciones de
/// horario/zonas, de modo que ninguna lectura/escritura quede fuera de la unidad serializada. La
/// agenda es profile-owned y tenant-neutral (D0-3): no se particiona por tenant.

import type { TransactionContext } from "@/shared/types/transaction-context";
import type { WeeklyScheduleBlock } from "../../domain/schedule-block";

/// Datos de creación de un bloque horario.
export interface CreateScheduleData {
  dayOfWeek: number;
  startMin: number;
  endMin: number;
}

/// Datos de actualización parcial de un bloque horario.
export interface UpdateScheduleData {
  startMin?: number;
  endMin?: number;
  isActive?: boolean;
}

export interface ScheduleRepository {
  /// Bloques activos del perfil, ordenados por día.
  listActiveByProfile(
    profileId: number,
    tx: TransactionContext,
  ): Promise<WeeklyScheduleBlock[]>;

  /// Bloque con ese `id` **y** ese `profileId`; `null` si no existe o es de otro profesional.
  findOwnedById(
    id: number,
    profileId: number,
    tx: TransactionContext,
  ): Promise<WeeklyScheduleBlock | null>;

  create(
    profileId: number,
    data: CreateScheduleData,
    tx: TransactionContext,
  ): Promise<WeeklyScheduleBlock>;

  update(
    id: number,
    data: UpdateScheduleData,
    tx: TransactionContext,
  ): Promise<WeeklyScheduleBlock>;

  /// Desactiva el bloque (soft delete). No lo elimina físicamente.
  deactivate(id: number, tx: TransactionContext): Promise<WeeklyScheduleBlock>;
}
