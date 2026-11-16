// src/modules/schedule/schedule.service.ts
/// Capa de compatibilidad del módulo `schedule` (legacy) sobre el contexto Scheduling (Fase 6).
///
/// El CRUD de horarios y la proyección pública viven ahora en el contexto Scheduling
/// (`src/modules/scheduling/`); este servicio ensambla sus casos de uso con los adaptadores Prisma
/// —fuera de la frontera pública— y los expone con la firma histórica del controlador.
import { PrismaActiveAffiliationChecker } from "@/modules/profiles/affiliations/infrastructure/prisma/prisma-active-affiliation-checker";
import { GetPublicScheduleUseCase } from "@/modules/scheduling/application/use-cases/get-public-schedule.use-case";
import { CreateScheduleUseCase } from "@/modules/scheduling/application/use-cases/create-schedule.use-case";
import { UpdateScheduleUseCase } from "@/modules/scheduling/application/use-cases/update-schedule.use-case";
import { DeactivateScheduleUseCase } from "@/modules/scheduling/application/use-cases/deactivate-schedule.use-case";
import { PrismaScheduleReader } from "@/modules/scheduling/infrastructure/prisma/prisma-schedule-reader";
import { PrismaScheduleRepository } from "@/modules/scheduling/infrastructure/prisma/prisma-schedule-repository";
import { PrismaActiveAppointmentReader } from "@/modules/scheduling/infrastructure/prisma/prisma-active-appointment-reader";
import { PrismaProfessionalProfileLocator } from "@/modules/scheduling/infrastructure/prisma/prisma-professional-profile-locator";
import { CreateScheduleDTO, UpdateScheduleDTO } from "./schedule.dto";

/// Lectura pública de la agenda: solo se expone en los tenants donde el profesional mantiene una
/// afiliación ACTIVE (D0-3). La agenda es del perfil y no guarda `tenantId`.
const getPublicSchedule = new GetPublicScheduleUseCase(
  new PrismaActiveAffiliationChecker(),
  new PrismaScheduleReader(),
);

/// Gestión de horarios del titular. Cada caso de uso abre su transacción y toma el lock de perfil
/// compartido (D0-9); los adaptadores Prisma se ensamblan aquí, no en la frontera del contexto.
const createSchedule = new CreateScheduleUseCase(
  new PrismaProfessionalProfileLocator(),
  new PrismaScheduleRepository(),
);

const updateSchedule = new UpdateScheduleUseCase(
  new PrismaProfessionalProfileLocator(),
  new PrismaScheduleRepository(),
  new PrismaActiveAppointmentReader(),
);

const deactivateSchedule = new DeactivateScheduleUseCase(
  new PrismaProfessionalProfileLocator(),
  new PrismaScheduleRepository(),
  new PrismaActiveAppointmentReader(),
);

export class ScheduleService {
  /// Crea un bloque de agenda para el titular autenticado.
  static create(userId: number, data: CreateScheduleDTO) {
    return createSchedule.execute({ userId, data });
  }

  /// Actualiza un bloque del titular autenticado (404 uniforme si es de otro profesional).
  static update(userId: number, scheduleId: number, data: UpdateScheduleDTO) {
    return updateSchedule.execute({ userId, scheduleId, data });
  }

  /// Desactiva (soft delete) un bloque del titular autenticado.
  static remove(userId: number, scheduleId: number) {
    return deactivateSchedule.execute({ userId, scheduleId });
  }

  /// Lista la agenda de un profesional dentro del tenant seleccionado.
  ///
  /// La agenda sólo se expone en tenants donde el profesional mantiene una afiliación activa; en
  /// caso contrario se trata como no encontrada para no revelar la existencia del perfil.
  ///
  /// @returns La lista de bloques horarios activos, o `null` si no pertenece al tenant.
  static findByProfessional(profileId: number, tenantId: number) {
    return getPublicSchedule.execute(profileId, tenantId);
  }
}
