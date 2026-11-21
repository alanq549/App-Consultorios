/// ARCHIVO: src/modules/scheduling/scheduling.wiring.ts
/// Composition Root del contexto Scheduling (Fase 6).
///
/// Ensambla los adaptadores Prisma internos con los casos de uso de gestión de horarios, la
/// proyección pública de la agenda y el cálculo de disponibilidad, y construye el controlador y su
/// router. Las dependencias inter-módulo (Profiles, Catalog) se reciben por parámetro y son
/// provistas exclusivamente por el wiring de aplicación (`app.wiring.ts`).

import type { ActiveAffiliationChecker } from "@/modules/profiles/affiliations/application/ports/active-affiliation-checker";
import type { CatalogReader } from "@/modules/catalog";
import { PrismaScheduleReader } from "./infrastructure/prisma/prisma-schedule-reader";
import { PrismaScheduleRepository } from "./infrastructure/prisma/prisma-schedule-repository";
import { PrismaActiveAppointmentReader } from "./infrastructure/prisma/prisma-active-appointment-reader";
import { PrismaProfessionalProfileLocator } from "./infrastructure/prisma/prisma-professional-profile-locator";
import { PrismaProfessionalTimeZoneReader } from "./infrastructure/prisma/prisma-professional-time-zone-reader";
import { GetPublicScheduleUseCase } from "./application/use-cases/get-public-schedule.use-case";
import { CreateScheduleUseCase } from "./application/use-cases/create-schedule.use-case";
import { UpdateScheduleUseCase } from "./application/use-cases/update-schedule.use-case";
import { DeactivateScheduleUseCase } from "./application/use-cases/deactivate-schedule.use-case";
import { GetAvailabilityUseCase } from "./application/use-cases/get-availability.use-case";
import { ValidateBookableSlotUseCase } from "./application/use-cases/validate-bookable-slot.use-case";
import { ScheduleController } from "./http/schedule.controller";
import { createScheduleRouter } from "./http/schedule.routes";

export interface SchedulingDependencies {
  /** Verificador de afiliación ACTIVE (Profiles) para la proyección pública de la agenda (D0-3). */
  affiliationChecker: ActiveAffiliationChecker;
  /** Contrato de lectura reservable de Catalog para la proyección de disponibilidad (D0-4). */
  catalogReader: CatalogReader;
}

export function createSchedulingCompositionRoot(deps: SchedulingDependencies) {
  // Adaptadores de persistencia del contexto (detalles internos, no se exportan por la frontera).
  const scheduleReader = new PrismaScheduleReader();
  const scheduleRepository = new PrismaScheduleRepository();
  const profileLocator = new PrismaProfessionalProfileLocator();
  const activeAppointments = new PrismaActiveAppointmentReader();
  const timeZones = new PrismaProfessionalTimeZoneReader();

  // Casos de uso
  const getPublicScheduleUseCase = new GetPublicScheduleUseCase(
    deps.affiliationChecker,
    scheduleReader,
  );
  const createScheduleUseCase = new CreateScheduleUseCase(
    profileLocator,
    scheduleRepository,
  );
  const updateScheduleUseCase = new UpdateScheduleUseCase(
    profileLocator,
    scheduleRepository,
    activeAppointments,
  );
  const deactivateScheduleUseCase = new DeactivateScheduleUseCase(
    profileLocator,
    scheduleRepository,
    activeAppointments,
  );
  const getAvailabilityUseCase = new GetAvailabilityUseCase({
    catalogReader: deps.catalogReader,
    timeZones,
    schedules: scheduleReader,
    appointments: activeAppointments,
  });
  const validateBookableSlotUseCase = new ValidateBookableSlotUseCase(scheduleReader, activeAppointments);

  // HTTP
  const scheduleController = new ScheduleController({
    getPublicScheduleUseCase,
    createScheduleUseCase,
    updateScheduleUseCase,
    deactivateScheduleUseCase,
  });
  const scheduleRouter = createScheduleRouter(scheduleController);

  return {
    scheduleRouter,
    getAvailability: getAvailabilityUseCase,
    validateBookableSlot: validateBookableSlotUseCase,
    useCases: {
      getPublicScheduleUseCase,
      createScheduleUseCase,
      updateScheduleUseCase,
      deactivateScheduleUseCase,
      getAvailabilityUseCase,
      validateBookableSlotUseCase,
    },
  };
}
