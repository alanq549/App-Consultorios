"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.APPOINTMENT_TRANSACTION_TIMEOUT_MS = void 0;
/**
 * Appointment aggregate transactions perform only database work and may contain several
 * tenant/ownership reads plus the atomic outbox write. Keep enough time for managed PostgreSQL
 * round trips without allowing external provider calls inside the transaction.
 */
exports.APPOINTMENT_TRANSACTION_TIMEOUT_MS = 15000;
