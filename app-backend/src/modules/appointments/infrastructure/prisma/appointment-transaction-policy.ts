/**
 * Appointment aggregate transactions perform only database work and may contain several
 * tenant/ownership reads plus the atomic outbox write. Keep enough time for managed PostgreSQL
 * round trips without allowing external provider calls inside the transaction.
 */
export const APPOINTMENT_TRANSACTION_TIMEOUT_MS = 15_000;
