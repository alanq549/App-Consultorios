export const GUEST_RETENTION_MONTHS = 24;

/**
 * Suma meses en UTC con aritmética de calendario explícita evitando el desbordamiento de `setUTCMonth`.
 * Si el día del mes original no existe en el mes destino (ej. 29 feb o día 31), se ajusta al último día del mes destino.
 */
export function addUtcMonths(date: Date, months: number): Date {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const day = date.getUTCDate();
  const hours = date.getUTCHours();
  const minutes = date.getUTCMinutes();
  const seconds = date.getUTCSeconds();
  const ms = date.getUTCMilliseconds();

  const totalMonths = month + months;
  const targetYear = year + Math.floor(totalMonths / 12);
  const targetMonth = ((totalMonths % 12) + 12) % 12;

  // Días máximos en el mes objetivo
  const daysInTargetMonth = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const targetDay = Math.min(day, daysInTargetMonth);

  return new Date(Date.UTC(targetYear, targetMonth, targetDay, hours, minutes, seconds, ms));
}

/**
 * Calcula la fecha de elegibilidad para anonimización:
 * exactamente 24 meses después del instante de fin de la cita más reciente con aritmética de calendario estricta.
 */
export function calculateGuestEligibility(latestEndsAt: Date): Date {
  return addUtcMonths(latestEndsAt, GUEST_RETENTION_MONTHS);
}
