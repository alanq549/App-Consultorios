/// ARCHIVO: src/modules/scheduling/domain/schedule-block.ts
/// Modelo de lectura del bloque semanal de la agenda (contexto Scheduling).
///
/// La agenda es **profile-owned y tenant-neutral** (Fase 3 E / D0-3): un bloque pertenece
/// exclusivamente a un `ProfessionalProfile` y **nunca** almacena `tenantId` ni `affiliationId`.
/// La visibilidad por tenant se resuelve por la afiliación ACTIVE del profesional, fuera de este
/// modelo; el tenant habilita la proyección, no la altera ni la clona.

/// D0-2: día de la semana en convención ISO `1=lunes … 7=domingo`.
export const ISO_DAY_MIN = 1;
export const ISO_DAY_MAX = 7;

/// Incremento de slot de la agenda (D0-7): los límites del bloque son múltiplos de 15 min.
export const SLOT_MINUTES = 15;

/// Minutos de un día completo.
export const MINUTES_PER_DAY = 1440;

/// Bloque horario semanal tal como se persiste y se proyecta públicamente. El conjunto de campos
/// coincide con la fila de `Schedule` para preservar el contrato HTTP vigente.
export interface WeeklyScheduleBlock {
  id: number;
  /// Perfil profesional propietario de la agenda (agenda global, no por tenant).
  profileId: number;
  /// ISO `1=lunes … 7=domingo` (D0-2).
  dayOfWeek: number;
  startMin: number;
  endMin: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}
