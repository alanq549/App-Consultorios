"use strict";
/// ARCHIVO: src/modules/scheduling/scheduling.wiring.ts
/// Composition Root del contexto Scheduling (Fase 6).
///
/// Ensambla los adaptadores Prisma internos con los casos de uso de gestión de horarios, la
/// proyección pública de la agenda y el cálculo de disponibilidad, y construye el controlador y su
/// router. Las dependencias inter-módulo (Profiles, Catalog) se reciben por parámetro y son
/// provistas exclusivamente por el wiring de aplicación (`app.wiring.ts`).
Object.defineProperty(exports, "__esModule", { value: true });
exports.createSchedulingCompositionRoot = createSchedulingCompositionRoot;
const prisma_schedule_reader_1 = require("./infrastructure/prisma/prisma-schedule-reader");
const prisma_schedule_repository_1 = require("./infrastructure/prisma/prisma-schedule-repository");
const prisma_active_appointment_reader_1 = require("./infrastructure/prisma/prisma-active-appointment-reader");
const prisma_professional_profile_locator_1 = require("./infrastructure/prisma/prisma-professional-profile-locator");
const prisma_professional_time_zone_reader_1 = require("./infrastructure/prisma/prisma-professional-time-zone-reader");
const get_public_schedule_use_case_1 = require("./application/use-cases/get-public-schedule.use-case");
const create_schedule_use_case_1 = require("./application/use-cases/create-schedule.use-case");
const update_schedule_use_case_1 = require("./application/use-cases/update-schedule.use-case");
const deactivate_schedule_use_case_1 = require("./application/use-cases/deactivate-schedule.use-case");
const get_availability_use_case_1 = require("./application/use-cases/get-availability.use-case");
const validate_bookable_slot_use_case_1 = require("./application/use-cases/validate-bookable-slot.use-case");
const schedule_controller_1 = require("./http/schedule.controller");
const schedule_routes_1 = require("./http/schedule.routes");
function createSchedulingCompositionRoot(deps) {
    // Adaptadores de persistencia del contexto (detalles internos, no se exportan por la frontera).
    const scheduleReader = new prisma_schedule_reader_1.PrismaScheduleReader();
    const scheduleRepository = new prisma_schedule_repository_1.PrismaScheduleRepository();
    const profileLocator = new prisma_professional_profile_locator_1.PrismaProfessionalProfileLocator();
    const activeAppointments = new prisma_active_appointment_reader_1.PrismaActiveAppointmentReader();
    const timeZones = new prisma_professional_time_zone_reader_1.PrismaProfessionalTimeZoneReader();
    // Casos de uso
    const getPublicScheduleUseCase = new get_public_schedule_use_case_1.GetPublicScheduleUseCase(deps.affiliationChecker, scheduleReader);
    const createScheduleUseCase = new create_schedule_use_case_1.CreateScheduleUseCase(profileLocator, scheduleRepository);
    const updateScheduleUseCase = new update_schedule_use_case_1.UpdateScheduleUseCase(profileLocator, scheduleRepository, activeAppointments);
    const deactivateScheduleUseCase = new deactivate_schedule_use_case_1.DeactivateScheduleUseCase(profileLocator, scheduleRepository, activeAppointments);
    const getAvailabilityUseCase = new get_availability_use_case_1.GetAvailabilityUseCase({
        catalogReader: deps.catalogReader,
        timeZones,
        schedules: scheduleReader,
        appointments: activeAppointments,
    });
    const validateBookableSlotUseCase = new validate_bookable_slot_use_case_1.ValidateBookableSlotUseCase(scheduleReader, activeAppointments);
    // HTTP
    const scheduleController = new schedule_controller_1.ScheduleController({
        getPublicScheduleUseCase,
        createScheduleUseCase,
        updateScheduleUseCase,
        deactivateScheduleUseCase,
    });
    const scheduleRouter = (0, schedule_routes_1.createScheduleRouter)(scheduleController);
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
