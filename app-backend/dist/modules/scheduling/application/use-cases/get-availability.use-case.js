"use strict";
/// ARCHIVO: src/modules/scheduling/application/use-cases/get-availability.use-case.ts
/// Caso de uso: proyectar la disponibilidad de un día (Fase 6, Misión 4 — D0-1/D0-4/D0-7/D0-8).
///
/// Scheduling es dueño de la política de slots (D0-4); este caso de uso la aplica usando la misma
/// agenda, zona, duración y criterios de ocupación que la reserva. La disponibilidad es una
/// **proyección informativa**: no reserva, no retiene y no garantiza persistencia. La reserva
/// revalida en su propia transacción con la misma semántica temporal.
///
/// La consulta es tenant-neutral en persistencia (agenda global por perfil, D0-3): el tenant solo
/// habilita la proyección verificando que la oferta sea reservable en él.
Object.defineProperty(exports, "__esModule", { value: true });
exports.GetAvailabilityUseCase = void 0;
const appointment_datetime_1 = require("@/shared/time/appointment-datetime");
const zoned_datetime_1 = require("@/shared/time/zoned-datetime");
const scheduling_errors_1 = require("../../domain/scheduling-errors");
const slot_policy_1 = require("../../domain/slot-policy");
const MS_PER_DAY = 86400000;
class GetAvailabilityUseCase {
    constructor(deps) {
        this.deps = deps;
    }
    async execute(input) {
        const { professionalProfileId, serviceId, tenantId, civil } = input;
        const { catalogReader, timeZones, schedules, appointments } = this.deps;
        /// La disponibilidad solo se expone para una oferta reservable en el tenant seleccionado.
        /// `null` → 404 uniforme (profesional no afiliado, oferta inactiva/de otro profesional, etc.).
        const service = await catalogReader.getBookableService(serviceId, professionalProfileId, tenantId);
        if (!service)
            return null;
        /// D0-1: la disponibilidad se calcula en la zona del profesional. Sin zona configurada no se
        /// ofrece (nunca se asume UTC ni la zona del proceso/tenant).
        const timeZone = await timeZones.findTimeZone(professionalProfileId);
        if (!timeZone)
            throw new scheduling_errors_1.AvailabilityTimeZoneUnavailableError();
        const now = this.deps.now ? this.deps.now() : new Date();
        const civilKey = (0, zoned_datetime_1.formatCivilDate)(civil);
        const todayKey = (0, zoned_datetime_1.formatCivilDate)((0, zoned_datetime_1.civilDateInTimeZone)(now, timeZone));
        /// Día ya concluido: nada que ofrecer.
        if (civilKey < todayKey)
            return [];
        const dayOfWeek = (0, zoned_datetime_1.toIsoWeekday)(civil);
        const blocks = (await schedules.listActiveBlocks(professionalProfileId)).filter((block) => block.dayOfWeek === dayOfWeek);
        /// P1: se leen también las citas del día anterior y posterior. Una cita puede cruzar medianoche
        /// (su fecha civil difiere de la solicitada) y, sin embargo, sus instantes reales sí caen en el
        /// rango; el solapamiento se decide por instantes, no por minutos locales.
        const appointmentDate = (0, zoned_datetime_1.civilDateToUtcMidnight)(civil);
        const occupied = await appointments.listOccupiedByProfileWindow(professionalProfileId, new Date(appointmentDate.getTime() - MS_PER_DAY), new Date(appointmentDate.getTime() + MS_PER_DAY));
        /// P2: una cita activa sin instantes autoritativos no puede datarse y NO se descarta del
        /// conjunto de ocupación: si se omitiera, la disponibilidad podría anunciar un slot que la
        /// reserva —que falla cerrada ante esa misma fila— rechazaría. Se falla explícitamente.
        const occupiedIntervals = occupied.map((appt) => {
            const instants = (0, appointment_datetime_1.tryAppointmentInstants)(appt);
            if (!instants)
                throw new scheduling_errors_1.AvailabilityUnresolvedAppointmentError();
            return instants;
        });
        /// D0-8: la disponibilidad se decide sobre instantes reales; los inicios/límites DST no
        /// representables se descartan y el bloque se cierra ese día.
        const generated = (0, slot_policy_1.generateAvailabilitySlots)({
            schedules: blocks.map((block) => ({
                startMin: block.startMin,
                endMin: block.endMin,
            })),
            appointments: occupiedIntervals,
            serviceDuration: service.durationMin,
            resolveInstant: (minuteOfDay) => (0, zoned_datetime_1.tryResolveZonedInstant)(civil, minuteOfDay, timeZone),
            localMinuteOf: (instant) => (0, zoned_datetime_1.localMinutesOfDay)(instant, timeZone),
        });
        /// D0-7: hoy no se ofrece ningún inicio ya transcurrido ni el inicio `<= ahora`.
        if (civilKey === todayKey) {
            const nowLocalMin = (0, zoned_datetime_1.localMinutesOfDay)(now, timeZone);
            return generated.filter((slot) => slot.startMin > nowLocalMin);
        }
        return generated;
    }
}
exports.GetAvailabilityUseCase = GetAvailabilityUseCase;
