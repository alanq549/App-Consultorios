/// ARCHIVO: src/modules/scheduling/index.ts
/// Frontera pública del contexto Scheduling (Fase 6).
///
/// Expone el modelo de lectura de la agenda, los puertos, la política de dominio y los casos de uso
/// (lectura pública y gestión de horarios). Los adaptadores de infraestructura (p. ej.
/// `PrismaScheduleReader`, `PrismaScheduleRepository`) son detalles internos y no se exportan: se
/// ensamblan fuera de la frontera, en la capa de compatibilidad (`src/modules/schedule/`) mientras
/// existan consumidores.

export {
  ISO_DAY_MIN,
  ISO_DAY_MAX,
  SLOT_MINUTES,
  MINUTES_PER_DAY,
} from "./domain/schedule-block";

export type { WeeklyScheduleBlock } from "./domain/schedule-block";

export type { ScheduleReader } from "./application/ports/schedule-reader.port";

export type {
  ScheduleRepository,
  CreateScheduleData,
  UpdateScheduleData,
} from "./application/ports/schedule-repository.port";

export type {
  ActiveAppointmentReader,
  ActiveAppointmentView,
} from "./application/ports/active-appointment-reader.port";

export type { ProfessionalProfileLocator } from "./application/ports/professional-profile-locator.port";

export type { ProfessionalTimeZoneReader } from "./application/ports/professional-time-zone-reader.port";

export {
  ScheduleDomainError,
  InvalidScheduleRangeError,
  ScheduleOverlapError,
  ScheduleNotFoundError,
  ScheduleCoverageError,
  ScheduleOwnerNotFoundError,
  AvailabilityTimeZoneUnavailableError,
  AvailabilityUnresolvedAppointmentError,
} from "./domain/scheduling-errors";

export {
  assertValidIsoWeekday,
  assertValidBlockRange,
  overlapsAnyBlock,
  isAppointmentCovered,
  resolveCoverageInterval,
} from "./domain/schedule-policy";

export type {
  BlockWindow,
  AppointmentInterval,
  ActiveAppointmentSnapshot,
} from "./domain/schedule-policy";

export {
  generateAvailabilitySlots,
  isBlockAlignedStart,
} from "./domain/slot-policy";

export type {
  AvailabilitySlot,
  SlotBlock,
  OccupiedInterval,
} from "./domain/slot-policy";

export { GetPublicScheduleUseCase } from "./application/use-cases/get-public-schedule.use-case";
export { CreateScheduleUseCase } from "./application/use-cases/create-schedule.use-case";
export { UpdateScheduleUseCase } from "./application/use-cases/update-schedule.use-case";
export { DeactivateScheduleUseCase } from "./application/use-cases/deactivate-schedule.use-case";
export { GetAvailabilityUseCase } from "./application/use-cases/get-availability.use-case";

export type {
  AvailabilityQuery,
  AvailabilityQueryInput,
  AvailabilityQueryDependencies,
} from "./application/use-cases/get-availability.use-case";

export { mapScheduleErrorToHttp } from "./http/schedule-error-mapper";
