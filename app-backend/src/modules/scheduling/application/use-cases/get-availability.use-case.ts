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

import type { BookableService, CatalogReader } from "@/modules/catalog";
import { tryAppointmentInstants } from "@/shared/time/appointment-datetime";
import {
  civilDateInTimeZone,
  civilDateToUtcMidnight,
  formatCivilDate,
  localMinutesOfDay,
  toIsoWeekday,
  tryResolveZonedInstant,
  type CivilDate,
} from "@/shared/time/zoned-datetime";
import {
  AvailabilityTimeZoneUnavailableError,
  AvailabilityUnresolvedAppointmentError,
} from "../../domain/scheduling-errors";
import {
  generateAvailabilitySlots,
  type AvailabilitySlot,
} from "../../domain/slot-policy";
import type { ActiveAppointmentReader } from "../ports/active-appointment-reader.port";
import type { ProfessionalTimeZoneReader } from "../ports/professional-time-zone-reader.port";
import type { ScheduleReader } from "../ports/schedule-reader.port";

const MS_PER_DAY = 86_400_000;

export interface AvailabilityQueryInput {
  professionalProfileId: number;
  serviceId: number;
  tenantId: number;
  /// Fecha civil solicitada (`YYYY-MM-DD`), interpretada en la zona del profesional.
  civil: CivilDate;
}

export interface AvailabilityQueryDependencies {
  catalogReader: CatalogReader;
  timeZones: ProfessionalTimeZoneReader;
  schedules: ScheduleReader;
  appointments: ActiveAppointmentReader;
  /// Reloj inyectable para decidir "hoy" y filtrar slots pasados de forma determinista en pruebas.
  now?: () => Date;
}

/// Contrato que consumen los módulos llamadores sin acoplarse a la implementación del caso de uso.
export interface AvailabilityQuery {
  execute(input: AvailabilityQueryInput): Promise<AvailabilitySlot[] | null>;
}

export class GetAvailabilityUseCase implements AvailabilityQuery {
  constructor(private readonly deps: AvailabilityQueryDependencies) {}

  async execute(
    input: AvailabilityQueryInput,
  ): Promise<AvailabilitySlot[] | null> {
    const { professionalProfileId, serviceId, tenantId, civil } = input;
    const { catalogReader, timeZones, schedules, appointments } = this.deps;

    /// La disponibilidad solo se expone para una oferta reservable en el tenant seleccionado.
    /// `null` → 404 uniforme (profesional no afiliado, oferta inactiva/de otro profesional, etc.).
    const service: BookableService | null =
      await catalogReader.getBookableService(
        serviceId,
        professionalProfileId,
        tenantId,
      );

    if (!service) return null;

    /// D0-1: la disponibilidad se calcula en la zona del profesional. Sin zona configurada no se
    /// ofrece (nunca se asume UTC ni la zona del proceso/tenant).
    const timeZone = await timeZones.findTimeZone(professionalProfileId);
    if (!timeZone) throw new AvailabilityTimeZoneUnavailableError();

    const now = this.deps.now ? this.deps.now() : new Date();
    const civilKey = formatCivilDate(civil);
    const todayKey = formatCivilDate(civilDateInTimeZone(now, timeZone));

    /// Día ya concluido: nada que ofrecer.
    if (civilKey < todayKey) return [];

    const dayOfWeek = toIsoWeekday(civil);
    const blocks = (await schedules.listActiveBlocks(professionalProfileId)).filter(
      (block) => block.dayOfWeek === dayOfWeek,
    );

    /// P1: se leen también las citas del día anterior y posterior. Una cita puede cruzar medianoche
    /// (su fecha civil difiere de la solicitada) y, sin embargo, sus instantes reales sí caen en el
    /// rango; el solapamiento se decide por instantes, no por minutos locales.
    const appointmentDate = civilDateToUtcMidnight(civil);
    const occupied = await appointments.listOccupiedByProfileWindow(
      professionalProfileId,
      new Date(appointmentDate.getTime() - MS_PER_DAY),
      new Date(appointmentDate.getTime() + MS_PER_DAY),
    );

    /// P2: una cita activa sin instantes autoritativos no puede datarse y NO se descarta del
    /// conjunto de ocupación: si se omitiera, la disponibilidad podría anunciar un slot que la
    /// reserva —que falla cerrada ante esa misma fila— rechazaría. Se falla explícitamente.
    const occupiedIntervals = occupied.map((appt) => {
      const instants = tryAppointmentInstants(appt);
      if (!instants) throw new AvailabilityUnresolvedAppointmentError();
      return instants;
    });

    /// D0-8: la disponibilidad se decide sobre instantes reales; los inicios/límites DST no
    /// representables se descartan y el bloque se cierra ese día.
    const generated = generateAvailabilitySlots({
      schedules: blocks.map((block) => ({
        startMin: block.startMin,
        endMin: block.endMin,
      })),
      appointments: occupiedIntervals,
      serviceDuration: service.durationMin,
      resolveInstant: (minuteOfDay) =>
        tryResolveZonedInstant(civil, minuteOfDay, timeZone),
      localMinuteOf: (instant) => localMinutesOfDay(instant, timeZone),
    });

    /// D0-7: hoy no se ofrece ningún inicio ya transcurrido ni el inicio `<= ahora`.
    if (civilKey === todayKey) {
      const nowLocalMin = localMinutesOfDay(now, timeZone);
      return generated.filter((slot) => slot.startMin > nowLocalMin);
    }

    return generated;
  }
}
