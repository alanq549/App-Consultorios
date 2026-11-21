"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AppointmentService = void 0;
const prisma_transaction_context_1 = require("../../src/shared/database/prisma-transaction-context");
const service_row_lock_1 = require("@/shared/database/service-row-lock");
const professional_profile_row_lock_1 = require("@/shared/database/professional-profile-row-lock");
const AppError_1 = require("../../src/shared/errors/AppError");
const appointment_participant_1 = require("./domain/appointment-participant");
const appointment_snapshot_1 = require("./domain/appointment-snapshot");
const guest_retention_1 = require("./domain/guest-retention");
const appointment_overlap_error_1 = require("./appointment-overlap-error");
const appointments_read_mapper_1 = require("./appointments-read.mapper");
const scheduling_1 = require("@/modules/scheduling");
const zoned_datetime_1 = require("@/shared/time/zoned-datetime");
const MINUTES_PER_HOUR = 60;
/// Cliente transaccional para las reservas. La creación de una cita se ejecuta dentro de una
/// transacción y toma el lock de fila de la oferta (`Service`) antes de leerla y de insertar,
/// compartiendo el punto de serialización con el ciclo de vida de la oferta en Catalog (D5).
const transactionRunner = new prisma_transaction_context_1.PrismaTransactionRunner();
class AppointmentService {
    /// Inyecta el contrato de lectura reservable de Catalog sin acoplar Appointments a su
    /// infraestructura de persistencia.
    static injectDependencies(deps) {
        AppointmentService.dependencies = { ...AppointmentService.dependencies, ...deps };
    }
    static getCatalogReader() {
        const reader = AppointmentService.dependencies?.catalogReader;
        if (!reader) {
            throw new Error("[AppointmentService] CatalogReader no ha sido inyectado. " +
                "Asegúrese de conectar las dependencias desde el composition root (src/app.wiring.ts).");
        }
        return reader;
    }
    static getBookableSlotValidator() {
        const validator = AppointmentService.dependencies?.bookableSlotValidator;
        if (!validator) {
            throw new Error("[AppointmentService] BookableSlotValidator no ha sido inyectado desde Scheduling.");
        }
        return validator;
    }
    // Booking persistence contract called by CreateAppointmentUseCase inside its UoW.
    static async createInTransaction(clientProfileId, data, tenantId, tx) {
        const catalogReader = AppointmentService.getCatalogReader();
        const db = (0, prisma_transaction_context_1.extractPrismaClientFromContext)(tx);
        const service = await catalogReader.getBookableService(data.serviceId, data.professionalProfileId, tenantId, tx);
        if (!service)
            return null;
        const timeZone = await this.resolveProfileTimeZone(db, data.professionalProfileId);
        const professionalSnapshot = await this.loadProfessionalSnapshot(db, data.professionalProfileId);
        const snapshot = (0, appointment_snapshot_1.createAppointmentSnapshot)({ service, professional: professionalSnapshot, tenantId });
        const civil = this.parseCivilDateOrThrow(data.date);
        const appointmentDate = (0, zoned_datetime_1.civilDateToUtcMidnight)(civil);
        const { startMin, endMin, startsAt, endsAt } = this.resolveReservationInstants(civil, data.startMin, service.durationMin, timeZone);
        if (startsAt <= new Date())
            throw new AppError_1.AppError("No puedes crear citas en el pasado", 400);
        try {
            await AppointmentService.getBookableSlotValidator().validate({
                professionalProfileId: data.professionalProfileId,
                civilDate: civil,
                appointmentDate,
                timeZone,
                startMin,
                startsAt,
                endsAt,
            }, tx);
        }
        catch (error) {
            if (error instanceof scheduling_1.BookableSlotRejectedError)
                throw new AppError_1.AppError(error.message, 409);
            throw error;
        }
        const participant = appointment_participant_1.AppointmentParticipant.fromClient(clientProfileId);
        const created = await this.persistAppointment(() => db.appointment.create({
            data: {
                clientProfileId: participant.clientProfileId,
                guestId: null,
                professionalProfileId: data.professionalProfileId,
                serviceId: data.serviceId,
                date: appointmentDate,
                startMin,
                endMin,
                timeZone,
                startsAt,
                endsAt,
                notes: data.notes,
                ...snapshot,
                snapshotStatus: "VERIFIED",
                creationSource: "APPLICATION",
            },
            include: {
                professional: { include: { user: true, specialties: { where: { status: "APPROVED" }, include: { specialty: true } } } },
                clientProfile: { include: { user: true } },
            },
        }));
        return this.mapToDTO(created, false, service);
    }
    /** @deprecated Compatibility entry point for existing internal callers; HTTP uses CreateAppointmentUseCase. */
    static async create(clientProfileId, data, tenantId) {
        const appointment = await transactionRunner.run(async (tx) => {
            await (0, professional_profile_row_lock_1.lockProfessionalProfileForUpdate)(data.professionalProfileId, tx);
            await (0, service_row_lock_1.lockServiceRowForUpdate)(data.serviceId, tx);
            return this.createInTransaction(clientProfileId, data, tenantId, tx);
        });
        return appointment;
    }
    // Crear cita para guest (reserva interna completa con guestId y endsAt)
    static async createGuestBooking(professionalProfileId, data, tenantId, tx) {
        if (!tx) {
            return transactionRunner.run(async (innerTx) => {
                await (0, professional_profile_row_lock_1.lockProfessionalProfileForUpdate)(professionalProfileId, innerTx);
                await (0, service_row_lock_1.lockServiceRowForUpdate)(data.serviceId, innerTx);
                return this.createGuestBooking(professionalProfileId, data, tenantId, innerTx);
            });
        }
        const catalogReader = AppointmentService.getCatalogReader();
        const db = (0, prisma_transaction_context_1.extractPrismaClientFromContext)(tx);
        const service = await catalogReader.getBookableService(data.serviceId, professionalProfileId, tenantId, tx);
        if (!service) {
            return null;
        }
        const timeZone = await this.resolveProfileTimeZone(db, professionalProfileId);
        const professionalSnapshot = await this.loadProfessionalSnapshot(db, professionalProfileId);
        const snapshot = (0, appointment_snapshot_1.createAppointmentSnapshot)({
            service,
            professional: professionalSnapshot,
            tenantId,
        });
        const civil = this.parseCivilDateOrThrow(data.date);
        const appointmentDate = (0, zoned_datetime_1.civilDateToUtcMidnight)(civil);
        const { startMin, endMin, startsAt, endsAt } = this.resolveReservationInstants(civil, data.startMin, service.durationMin, timeZone);
        const now = new Date();
        if (startsAt <= now) {
            throw new AppError_1.AppError("No puedes crear citas en el pasado", 400);
        }
        try {
            await AppointmentService.getBookableSlotValidator().validate({
                professionalProfileId,
                civilDate: civil,
                appointmentDate,
                timeZone,
                startMin,
                startsAt,
                endsAt,
            }, tx);
        }
        catch (error) {
            if (error instanceof scheduling_1.BookableSlotRejectedError)
                throw new AppError_1.AppError(error.message, 409);
            throw error;
        }
        // D0-2: sin deduplicar por email/nombre — cada reserva guest genera su identidad independiente
        const guest = await db.guestClient.create({
            data: {
                name: data.guestName,
                email: data.guestEmail ?? null,
                phone: data.guestPhone ?? null,
            },
        });
        // Invariante de dominio D0-1: participante XOR
        const participant = appointment_participant_1.AppointmentParticipant.fromGuest(guest.id);
        const created = await this.persistAppointment(() => db.appointment.create({
            data: {
                guestId: participant.guestId,
                clientProfileId: null,
                professionalProfileId,
                serviceId: data.serviceId,
                date: appointmentDate,
                startMin,
                endMin,
                /// Snapshot de zona e instantes autoritativos (D0-1).
                timeZone,
                startsAt,
                endsAt,
                notes: data.notes,
                ...snapshot,
                snapshotStatus: "VERIFIED",
                creationSource: "APPLICATION",
            },
            include: {
                professional: {
                    include: {
                        user: true,
                        specialties: {
                            where: { status: "APPROVED" },
                            include: { specialty: true },
                        },
                    },
                },
                guest: true,
            },
        }));
        // D0-12: recalcular elegibilidad a partir de MAX(endsAt) de todas las citas del guest
        const aggregate = await db.appointment.aggregate({
            where: { guestId: guest.id, endsAt: { not: null } },
            _max: { endsAt: true },
        });
        const maxEndsAt = aggregate._max.endsAt && aggregate._max.endsAt > endsAt
            ? aggregate._max.endsAt
            : endsAt;
        const eligibleAt = (0, guest_retention_1.calculateGuestEligibility)(maxEndsAt);
        await db.guestRetention.upsert({
            where: { guestId: guest.id },
            create: {
                guestId: guest.id,
                eligibleAt,
                status: "PENDING",
            },
            update: {
                eligibleAt,
            },
        });
        return {
            appointment: this.mapToDTO(created, true, service),
            guestId: guest.id,
            endsAt: maxEndsAt,
        };
    }
    // Crear cita para guest (retrocompatibilidad)
    static async createGuest(professionalProfileId, data, tenantId) {
        const booking = await this.createGuestBooking(professionalProfileId, data, tenantId);
        return booking ? booking.appointment : null;
    }
    // -----------------------------
    // 🔒 Helpers privados
    // -----------------------------
    /// Lee la zona horaria del profesional dentro de la transacción de reserva. Sin zona configurada,
    /// la reserva falla explícitamente (D0-1): nunca se asume UTC ni la zona del host.
    static async resolveProfileTimeZone(db, professionalProfileId) {
        const profile = await db.professionalProfile.findUnique({
            where: { id: professionalProfileId },
            select: { timeZone: true },
        });
        const timeZone = profile?.timeZone ?? null;
        if (!timeZone) {
            throw new AppError_1.AppError("El profesional aún no ha configurado su zona horaria; no es posible reservar.", 409);
        }
        return timeZone;
    }
    static async loadProfessionalSnapshot(db, professionalProfileId) {
        const profile = await db.professionalProfile.findUnique({
            where: { id: professionalProfileId },
            select: { name: true, lastName: true },
        });
        if (!profile) {
            throw new AppError_1.AppError("Perfil profesional no encontrado", 404);
        }
        return { name: profile.name, lastName: profile.lastName };
    }
    /// Descompone la fecha civil validando que sea un día de calendario real.
    static parseCivilDateOrThrow(date) {
        try {
            return (0, zoned_datetime_1.parseCivilDate)(date);
        }
        catch (err) {
            if (err instanceof zoned_datetime_1.InvalidCivilDateError) {
                throw new AppError_1.AppError("Fecha inválida", 400);
            }
            throw err;
        }
    }
    /// Resuelve los instantes autoritativos de una reserva a partir de la fecha civil y la zona.
    ///
    /// `startsAt` es el instante real del inicio; `endsAt` es el fin por **tiempo transcurrido**
    /// (D0-8), por lo que cruza correctamente un cambio DST. `endMin` es el **minuto local real** del
    /// fin en la misma fecha civil del inicio (P1); si el fin cae en el día civil siguiente, `endMin`
    /// resulta menor que `startMin` (señal de cruce de medianoche). `startsAt`/`endsAt` son siempre
    /// los valores autoritativos.
    static resolveReservationInstants(civil, startMin, durationMin, timeZone) {
        let startsAt;
        try {
            startsAt = (0, zoned_datetime_1.resolveZonedInstant)(civil, startMin, timeZone);
        }
        catch (err) {
            if (err instanceof zoned_datetime_1.NonexistentLocalTimeError ||
                err instanceof zoned_datetime_1.AmbiguousLocalTimeError) {
                throw new AppError_1.AppError("La hora de inicio solicitada no es representable de forma única en la zona del profesional (transición DST).", 409);
            }
            throw err;
        }
        const endsAt = new Date(startsAt.getTime() + durationMin * MINUTES_PER_HOUR * 1000);
        const endMin = (0, zoned_datetime_1.localMinutesOfDay)(endsAt, timeZone);
        return { startMin, endMin, startsAt, endsAt };
    }
    /// D0-5 (Misión 5): persiste la cita tratando la constraint de exclusión de PostgreSQL como
    /// autoridad final. La validación de dominio (`validateOverlap`) da la respuesta clara en el caso
    /// normal; si dos escrituras concurrentes se intercalan entre la validación y el `INSERT`, el
    /// motor rechaza la segunda con SQLSTATE `23P01` y aquí se traduce a un conflicto controlado
    /// (409). Cualquier otro error se propaga sin enmascarar.
    static async persistAppointment(create) {
        try {
            return await create();
        }
        catch (err) {
            if ((0, appointment_overlap_error_1.isAppointmentOverlapViolation)(err)) {
                throw new AppError_1.AppError("Horario ocupado", 409);
            }
            throw err;
        }
    }
    // Mapper común a DTO
    static mapToDTO(appointment, isGuest = false,
    /// Misión 5: snapshot de la oferta resuelta por `CatalogReader`. Los flujos de reserva lo
    /// proporcionan para no depender de la relación Prisma `appointment.service`; los flujos de
    /// lectura histórica lo omiten y derivan el bloque del `service` incluido.
    serviceSnapshot) {
        return (0, appointments_read_mapper_1.mapAppointmentToDTO)(appointment, isGuest, serviceSnapshot);
    }
}
exports.AppointmentService = AppointmentService;
