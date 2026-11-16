/// ARCHIVO: src/shared/time/appointment-datetime.ts
/// Utilidades transversales de fecha/hora para citas (PRE-D5, Fase 5 - Misión 4).
///
/// Estándar canónico de D5: la fecha calendario de una cita (`Appointment.date`) representa
/// estrictamente la **medianoche en UTC** (`T00:00:00.000Z`). El instante real de la cita se
/// obtiene combinando esa fecha con los minutos del día en UTC.
///
/// Se ubica en `shared/` para que tanto Appointments (creación/persistencia) como Catalog
/// (política de desactivación de ofertas) usen exactamente la misma aritmética sin acoplarse
/// entre módulos.

/// Convierte una fecha calendario `YYYY-MM-DD` a su instante de medianoche en UTC.
///
/// A diferencia de `new Date("...T00:00:00")`, que interpreta la medianoche en la zona horaria
/// local del servidor, esta función es independiente de la zona horaria del proceso.
export function parseCalendarDateUTC(date: string): Date {
  const [year, month, day] = date.split("-").map((part) => Number(part));
  return new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));
}

/// Construye el instante UTC real de una cita combinando su fecha (UTC) con los minutos del día.
///
/// Es la **aritmética legacy canónica** referida por D5: se aplica sobre fechas ya normalizadas a
/// medianoche UTC para obtener el instante de inicio o fin de una cita. Fase 6 la conserva como
/// mapping aprobado de las filas históricas (D0-1: `timeZone=UTC`, `startsAt/endsAt` derivados
/// exactamente de esta combinación).
export function buildUTCDate(baseDate: Date, minutes: number): Date {
  const utc = Date.UTC(
    baseDate.getUTCFullYear(),
    baseDate.getUTCMonth(),
    baseDate.getUTCDate(),
    0,
    minutes,
    0,
    0,
  );

  return new Date(utc);
}

/// Instante de una cita con `startsAt`/`endsAt` ya persistidos (contrato Fase 6).
interface AppointmentInstantSource {
  date: Date;
  startMin: number;
  endMin: number;
  startsAt: Date | null;
  endsAt: Date | null;
}

/// La fila no puede datarse sin reinterpretar datos no canónicos.
///
/// Se lanza cuando la cita no tiene ambos instantes autoritativos y su fecha civil **no** está en
/// medianoche UTC (o cuando sólo uno de los dos instantes está presente). La migración de la Fase
/// 6 excluye exactamente esas filas del backfill: quedan pendientes de resolución manual y NO
/// deben participar del flujo normal ni interpretarse como ya reconciliadas (P2).
export class UnresolvedAppointmentInstantError extends Error {
  constructor(appointment: { date: Date }) {
    super(
      `[Tiempo] La cita no tiene instantes autoritativos y su fecha (${appointment.date.toISOString()}) ` +
        `no es canónica (medianoche UTC); requiere resolución manual antes de usarse.`,
    );
    this.name = "UnresolvedAppointmentInstantError";
  }
}

/// `true` solo si la fecha civil está codificada como medianoche UTC exacta (dato canónico D5).
function isUtcMidnight(date: Date): boolean {
  return (
    date.getUTCHours() === 0 &&
    date.getUTCMinutes() === 0 &&
    date.getUTCSeconds() === 0 &&
    date.getUTCMilliseconds() === 0
  );
}

/// Instantes autoritativos de una cita.
///
/// Fase 6 prefiere `startsAt`/`endsAt` (instantes UTC persistidos). El mapping legacy aprobado de
/// D0-1 (fecha civil a medianoche UTC + minutos locales interpretados como UTC) se aplica **solo**
/// cuando la fila es canónica —fecha a medianoche UTC— y ambos instantes están ausentes. Las filas
/// no canónicas o con instantes mixtos lanzan `UnresolvedAppointmentInstantError` para no
/// reinterpretarlas silenciosamente. Nunca se usa la zona del proceso ni la del profesional.
export function appointmentInstants(appointment: AppointmentInstantSource): {
  startsAt: Date;
  endsAt: Date;
} {
  const { startsAt, endsAt } = appointment;

  if (startsAt != null && endsAt != null) {
    return { startsAt, endsAt };
  }

  /// Instantes mixtos: la fila es inconsistente y no puede datarse.
  if (startsAt != null || endsAt != null) {
    throw new UnresolvedAppointmentInstantError(appointment);
  }

  /// Ambos ausentes: solo se admite el mapping legacy sobre fechas canónicas.
  if (!isUtcMidnight(appointment.date)) {
    throw new UnresolvedAppointmentInstantError(appointment);
  }

  return {
    startsAt: buildUTCDate(appointment.date, appointment.startMin),
    endsAt: buildUTCDate(appointment.date, appointment.endMin),
  };
}

/// Variante tolerante: devuelve `null` cuando la fila no puede datarse (instantes mixtos o fecha no
/// canónica sin instantes). Los flujos de lectura/lote la omiten en lugar de reinterpretarla (P2).
export function tryAppointmentInstants(
  appointment: AppointmentInstantSource,
): { startsAt: Date; endsAt: Date } | null {
  try {
    return appointmentInstants(appointment);
  } catch (err) {
    if (err instanceof UnresolvedAppointmentInstantError) return null;
    throw err;
  }
}
