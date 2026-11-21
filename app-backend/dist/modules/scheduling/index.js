"use strict";
/// ARCHIVO: src/modules/scheduling/index.ts
/// Frontera pública del contexto Scheduling (Fase 6).
///
/// Expone el modelo de lectura de la agenda, los puertos, la política de dominio, los casos de uso,
/// el DTO de entrada y el controlador/router HTTP. Los adaptadores de infraestructura (p. ej.
/// `PrismaScheduleReader`, `PrismaScheduleRepository`) son detalles internos y no se exportan: se
/// ensamblan en el composition root del contexto (`scheduling.wiring.ts`), dentro de la frontera.
Object.defineProperty(exports, "__esModule", { value: true });
exports.mapScheduleErrorToHttp = exports.createScheduleRouter = exports.ScheduleController = exports.UpdateScheduleSchema = exports.CreateScheduleSchema = exports.GetAvailabilityUseCase = exports.DeactivateScheduleUseCase = exports.UpdateScheduleUseCase = exports.CreateScheduleUseCase = exports.GetPublicScheduleUseCase = exports.isBlockAlignedStart = exports.generateAvailabilitySlots = exports.resolveCoverageInterval = exports.isAppointmentCovered = exports.overlapsAnyBlock = exports.assertValidBlockRange = exports.assertValidIsoWeekday = exports.AvailabilityUnresolvedAppointmentError = exports.AvailabilityTimeZoneUnavailableError = exports.ScheduleOwnerNotFoundError = exports.ScheduleCoverageError = exports.ScheduleNotFoundError = exports.ScheduleOverlapError = exports.InvalidScheduleRangeError = exports.ScheduleDomainError = exports.BookableSlotRejectedError = exports.ValidateBookableSlotUseCase = exports.MINUTES_PER_DAY = exports.SLOT_MINUTES = exports.ISO_DAY_MAX = exports.ISO_DAY_MIN = void 0;
var schedule_block_1 = require("./domain/schedule-block");
Object.defineProperty(exports, "ISO_DAY_MIN", { enumerable: true, get: function () { return schedule_block_1.ISO_DAY_MIN; } });
Object.defineProperty(exports, "ISO_DAY_MAX", { enumerable: true, get: function () { return schedule_block_1.ISO_DAY_MAX; } });
Object.defineProperty(exports, "SLOT_MINUTES", { enumerable: true, get: function () { return schedule_block_1.SLOT_MINUTES; } });
Object.defineProperty(exports, "MINUTES_PER_DAY", { enumerable: true, get: function () { return schedule_block_1.MINUTES_PER_DAY; } });
var validate_bookable_slot_use_case_1 = require("./application/use-cases/validate-bookable-slot.use-case");
Object.defineProperty(exports, "ValidateBookableSlotUseCase", { enumerable: true, get: function () { return validate_bookable_slot_use_case_1.ValidateBookableSlotUseCase; } });
Object.defineProperty(exports, "BookableSlotRejectedError", { enumerable: true, get: function () { return validate_bookable_slot_use_case_1.BookableSlotRejectedError; } });
var scheduling_errors_1 = require("./domain/scheduling-errors");
Object.defineProperty(exports, "ScheduleDomainError", { enumerable: true, get: function () { return scheduling_errors_1.ScheduleDomainError; } });
Object.defineProperty(exports, "InvalidScheduleRangeError", { enumerable: true, get: function () { return scheduling_errors_1.InvalidScheduleRangeError; } });
Object.defineProperty(exports, "ScheduleOverlapError", { enumerable: true, get: function () { return scheduling_errors_1.ScheduleOverlapError; } });
Object.defineProperty(exports, "ScheduleNotFoundError", { enumerable: true, get: function () { return scheduling_errors_1.ScheduleNotFoundError; } });
Object.defineProperty(exports, "ScheduleCoverageError", { enumerable: true, get: function () { return scheduling_errors_1.ScheduleCoverageError; } });
Object.defineProperty(exports, "ScheduleOwnerNotFoundError", { enumerable: true, get: function () { return scheduling_errors_1.ScheduleOwnerNotFoundError; } });
Object.defineProperty(exports, "AvailabilityTimeZoneUnavailableError", { enumerable: true, get: function () { return scheduling_errors_1.AvailabilityTimeZoneUnavailableError; } });
Object.defineProperty(exports, "AvailabilityUnresolvedAppointmentError", { enumerable: true, get: function () { return scheduling_errors_1.AvailabilityUnresolvedAppointmentError; } });
var schedule_policy_1 = require("./domain/schedule-policy");
Object.defineProperty(exports, "assertValidIsoWeekday", { enumerable: true, get: function () { return schedule_policy_1.assertValidIsoWeekday; } });
Object.defineProperty(exports, "assertValidBlockRange", { enumerable: true, get: function () { return schedule_policy_1.assertValidBlockRange; } });
Object.defineProperty(exports, "overlapsAnyBlock", { enumerable: true, get: function () { return schedule_policy_1.overlapsAnyBlock; } });
Object.defineProperty(exports, "isAppointmentCovered", { enumerable: true, get: function () { return schedule_policy_1.isAppointmentCovered; } });
Object.defineProperty(exports, "resolveCoverageInterval", { enumerable: true, get: function () { return schedule_policy_1.resolveCoverageInterval; } });
var slot_policy_1 = require("./domain/slot-policy");
Object.defineProperty(exports, "generateAvailabilitySlots", { enumerable: true, get: function () { return slot_policy_1.generateAvailabilitySlots; } });
Object.defineProperty(exports, "isBlockAlignedStart", { enumerable: true, get: function () { return slot_policy_1.isBlockAlignedStart; } });
var get_public_schedule_use_case_1 = require("./application/use-cases/get-public-schedule.use-case");
Object.defineProperty(exports, "GetPublicScheduleUseCase", { enumerable: true, get: function () { return get_public_schedule_use_case_1.GetPublicScheduleUseCase; } });
var create_schedule_use_case_1 = require("./application/use-cases/create-schedule.use-case");
Object.defineProperty(exports, "CreateScheduleUseCase", { enumerable: true, get: function () { return create_schedule_use_case_1.CreateScheduleUseCase; } });
var update_schedule_use_case_1 = require("./application/use-cases/update-schedule.use-case");
Object.defineProperty(exports, "UpdateScheduleUseCase", { enumerable: true, get: function () { return update_schedule_use_case_1.UpdateScheduleUseCase; } });
var deactivate_schedule_use_case_1 = require("./application/use-cases/deactivate-schedule.use-case");
Object.defineProperty(exports, "DeactivateScheduleUseCase", { enumerable: true, get: function () { return deactivate_schedule_use_case_1.DeactivateScheduleUseCase; } });
var get_availability_use_case_1 = require("./application/use-cases/get-availability.use-case");
Object.defineProperty(exports, "GetAvailabilityUseCase", { enumerable: true, get: function () { return get_availability_use_case_1.GetAvailabilityUseCase; } });
var schedule_dto_1 = require("./application/dto/schedule.dto");
Object.defineProperty(exports, "CreateScheduleSchema", { enumerable: true, get: function () { return schedule_dto_1.CreateScheduleSchema; } });
Object.defineProperty(exports, "UpdateScheduleSchema", { enumerable: true, get: function () { return schedule_dto_1.UpdateScheduleSchema; } });
var schedule_controller_1 = require("./http/schedule.controller");
Object.defineProperty(exports, "ScheduleController", { enumerable: true, get: function () { return schedule_controller_1.ScheduleController; } });
var schedule_routes_1 = require("./http/schedule.routes");
Object.defineProperty(exports, "createScheduleRouter", { enumerable: true, get: function () { return schedule_routes_1.createScheduleRouter; } });
var schedule_error_mapper_1 = require("./http/schedule-error-mapper");
Object.defineProperty(exports, "mapScheduleErrorToHttp", { enumerable: true, get: function () { return schedule_error_mapper_1.mapScheduleErrorToHttp; } });
