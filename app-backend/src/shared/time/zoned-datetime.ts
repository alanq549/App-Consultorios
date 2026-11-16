/// ARCHIVO: src/shared/time/zoned-datetime.ts
/// Semántica temporal con zona horaria IANA (Fase 6, Misión 1 — D0-1/D0-2/D0-8).
///
/// Contrato aprobado:
/// - `Appointment.date` es una **fecha civil** (`YYYY-MM-DD`) codificada a medianoche UTC; se
///   conserva como columna de fecha, no como instante.
/// - `startMin`/`endMin` son **minutos locales** del día en la zona del profesional.
/// - `startsAt`/`endsAt` son los **instantes UTC autoritativos** (`Timestamptz(3)`).
///
/// Este módulo es independiente de la zona horaria del proceso: NUNCA usa la hora local de Node.
/// Se apoya en `Intl.DateTimeFormat` (ICU) para resolver el offset real de una zona IANA y detecta
/// horas locales inexistentes o ambiguas provocadas por transiciones DST (D0-8).

const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 86_400_000;
const MINUTES_PER_DAY = 1_440;

/// Fecha civil sin zona: `month` en 1–12, `day` en 1–31.
export interface CivilDate {
  year: number;
  month: number;
  day: number;
}

export class InvalidCivilDateError extends Error {
  constructor(date: string) {
    super(`[Tiempo] Fecha civil inválida: "${date}". Se espera el formato YYYY-MM-DD.`);
    this.name = "InvalidCivilDateError";
  }
}

export class InvalidTimeZoneError extends Error {
  constructor(timeZone: string) {
    super(
      `[Tiempo] Zona horaria inválida: "${timeZone}". Se espera un identificador IANA existente ` +
        `(ej. "America/Mexico_City").`,
    );
    this.name = "InvalidTimeZoneError";
  }
}

/// La hora local solicitada no existe ese día por un salto DST hacia adelante (D0-8).
export class NonexistentLocalTimeError extends Error {
  constructor(civil: CivilDate, minutes: number, timeZone: string) {
    super(
      `[Tiempo] La hora local ${minutes} min de ${formatCivilDate(civil)} no existe en "${timeZone}" ` +
        `(transición DST hacia adelante).`,
    );
    this.name = "NonexistentLocalTimeError";
  }
}

/// La hora local solicitada ocurre dos veces ese día por un retroceso DST (D0-8).
export class AmbiguousLocalTimeError extends Error {
  constructor(civil: CivilDate, minutes: number, timeZone: string) {
    super(
      `[Tiempo] La hora local ${minutes} min de ${formatCivilDate(civil)} es ambigua en "${timeZone}" ` +
        `(transición DST hacia atrás).`,
    );
    this.name = "AmbiguousLocalTimeError";
  }
}

/// Valida y descompone una fecha civil `YYYY-MM-DD`, rechazando días fuera de calendario.
export function parseCivilDate(date: string): CivilDate {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) throw new InvalidCivilDateError(date);

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    throw new InvalidCivilDateError(date);
  }

  return { year, month, day };
}

/// Serializa una fecha civil a `YYYY-MM-DD`.
export function formatCivilDate(civil: CivilDate): string {
  const year = String(civil.year).padStart(4, "0");
  const month = String(civil.month).padStart(2, "0");
  const day = String(civil.day).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/// Instante de medianoche UTC que codifica la fecha civil en la columna `Appointment.date`.
export function civilDateToUtcMidnight(civil: CivilDate): Date {
  return new Date(Date.UTC(civil.year, civil.month - 1, civil.day, 0, 0, 0, 0));
}

/// Día de la semana ISO `1=lunes … 7=domingo` de una fecha civil (D0-2).
///
/// El día lógico depende solo del calendario, no de la zona horaria del profesional.
export function toIsoWeekday(civil: CivilDate): number {
  const jsDay = new Date(Date.UTC(civil.year, civil.month - 1, civil.day)).getUTCDay();
  return jsDay === 0 ? 7 : jsDay;
}

/// Valida que `timeZone` sea un identificador IANA aceptado por la plataforma.
export function isValidTimeZone(timeZone: unknown): timeZone is string {
  if (typeof timeZone !== "string" || timeZone.length === 0) return false;
  try {
    // `Intl` lanza `RangeError` para identificadores desconocidos.
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

/// Lanza `InvalidTimeZoneError` si el identificador no es IANA válido.
export function assertValidTimeZone(timeZone: string): void {
  if (!isValidTimeZone(timeZone)) throw new InvalidTimeZoneError(timeZone);
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function getFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatterCache.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formatterCache.set(timeZone, formatter);
  }
  return formatter;
}

/// Desfase de la zona respecto de UTC para un instante dado (local − UTC), en milisegundos.
function getTimeZoneOffsetMs(instant: Date, timeZone: string): number {
  const parts = getFormatter(timeZone).formatToParts(instant);
  const read = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  const asUtc = Date.UTC(
    read("year"),
    read("month") - 1,
    read("day"),
    read("hour"),
    read("minute"),
    read("second"),
  );
  return asUtc - instant.getTime();
}

/// Representa el instante como “hora de pared” de la zona expresada en ms desde epoch.
function localWallClockMs(instant: Date, timeZone: string): number {
  return instant.getTime() + getTimeZoneOffsetMs(instant, timeZone);
}

/// Candidatos UTC que exhiben exactamente la hora de pared solicitada.
///
/// 0 → hora inexistente (salto DST hacia adelante); 1 → instante único; 2 → hora ambigua (D0-8).
function resolveCandidates(civil: CivilDate, minutes: number, timeZone: string): Date[] {
  const wall = Date.UTC(civil.year, civil.month - 1, civil.day, 0, minutes, 0, 0);

  // Sondea offsets a ambos lados de la transición para cubrir los dos lados de un cambio DST.
  const offsets = new Set<number>();
  for (const probe of [wall - MS_PER_DAY, wall, wall + MS_PER_DAY]) {
    offsets.add(getTimeZoneOffsetMs(new Date(probe), timeZone));
  }

  const candidates = new Map<number, Date>();
  for (const offset of offsets) {
    for (const delta of [-MS_PER_HOUR, 0, MS_PER_HOUR]) {
      const ms = wall - offset + delta;
      candidates.set(ms, new Date(ms));
    }
  }

  return [...candidates.values()]
    .filter((instant) => localWallClockMs(instant, timeZone) === wall)
    .sort((a, b) => a.getTime() - b.getTime());
}

/// Resuelve el instante UTC autoritativo de una hora local en una zona IANA.
///
/// @throws InvalidTimeZoneError, NonexistentLocalTimeError, AmbiguousLocalTimeError.
export function resolveZonedInstant(
  civil: CivilDate,
  minutes: number,
  timeZone: string,
): Date {
  assertValidTimeZone(timeZone);

  const candidates = resolveCandidates(civil, minutes, timeZone);
  if (candidates.length === 0) throw new NonexistentLocalTimeError(civil, minutes, timeZone);
  if (candidates.length > 1) throw new AmbiguousLocalTimeError(civil, minutes, timeZone);

  return candidates[0];
}

/// Variante tolerante para límites de bloque: devuelve `null` si el instante no es único (D0-8).
export function tryResolveZonedInstant(
  civil: CivilDate,
  minutes: number,
  timeZone: string,
): Date | null {
  assertValidTimeZone(timeZone);

  const candidates = resolveCandidates(civil, minutes, timeZone);
  return candidates.length === 1 ? candidates[0] : null;
}

/// Duración en minutos del día civil en la zona (23, 24 o 25 h según DST).
export function civilDayLengthMinutes(civil: CivilDate, timeZone: string): number {
  assertValidTimeZone(timeZone);
  const start = civilDateToUtcMidnight(civil);
  const nextDay = new Date(start.getTime() + MS_PER_DAY);
  const nextCivil: CivilDate = {
    year: nextDay.getUTCFullYear(),
    month: nextDay.getUTCMonth() + 1,
    day: nextDay.getUTCDate(),
  };
  const startInstant = resolveZonedInstant(civil, 0, timeZone);
  const endInstant = resolveZonedInstant(nextCivil, 0, timeZone);
  return Math.round((endInstant.getTime() - startInstant.getTime()) / 60_000);
}

/// Minutos locales transcurridos del día para un instante dado en la zona indicada.
export function localMinutesOfDay(instant: Date, timeZone: string): number {
  const wall = localWallClockMs(instant, timeZone);
  const civil = new Date(wall);
  return civil.getUTCHours() * 60 + civil.getUTCMinutes();
}

/// Fecha civil vigente en la zona IANA para un instante dado.
///
/// Necesaria para decidir "hoy" desde la perspectiva del profesional, sin usar la zona del proceso.
export function civilDateInTimeZone(instant: Date, timeZone: string): CivilDate {
  assertValidTimeZone(timeZone);
  const wall = new Date(localWallClockMs(instant, timeZone));
  return {
    year: wall.getUTCFullYear(),
    month: wall.getUTCMonth() + 1,
    day: wall.getUTCDate(),
  };
}

/// `true` si `minutes` cae dentro del día civil (0 inclusive, 1440 exclusivo).
export function isValidMinuteOfDay(minutes: number): boolean {
  return Number.isInteger(minutes) && minutes >= 0 && minutes < MINUTES_PER_DAY;
}
