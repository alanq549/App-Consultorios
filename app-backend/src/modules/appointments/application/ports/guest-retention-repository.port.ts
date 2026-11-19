import { TransactionContext } from "@/shared/types/transaction-context";
import { GuestAppointmentCheck } from "../../domain/guest-retention";

export interface GuestRetentionRecord {
  id: number;
  guestId: number;
  eligibleAt: Date | null;
  status: "PENDING" | "LEASED" | "ANONYMIZED" | "FAILED";
  leaseToken: string | null;
  leaseUntil: Date | null;
  attemptCount: number;
  nextAttemptAt: Date | null;
  lastAttemptAt: Date | null;
  lastErrorCode: string | null;
  anonymizedAt: Date | null;
}

export interface GuestRetentionClaim {
  id: number;
  guestId: number;
  leaseToken: string;
  leaseUntil: Date;
  attemptCount: number;
}

export interface CreateHoldEventInput {
  holdId: string;
  guestId: number;
  action: "HOLD" | "RELEASE";
  actorRef: string;
  reasonCode: string;
  reasonText?: string | null;
  occurredAt?: Date;
}

export interface CreateJobAuditInput {
  guestId: number;
  action: string;
  actorRef: string;
  reasonCode: string;
  reasonText?: string | null;
  occurredAt?: Date;
  previousAttemptCount: number;
}

export interface GuestRetentionRepositoryPort {
  findByGuestId(guestId: number, tx?: TransactionContext): Promise<GuestRetentionRecord | null>;

  upsertEligibility(guestId: number, eligibleAt: Date | null, tx?: TransactionContext): Promise<void>;

  /**
   * Reclama un lote de registros pendientes o vencidos para anonimizar con `FOR UPDATE SKIP LOCKED`.
   */
  claimBatchForAnonymization(
    batchSize: number,
    leaseDurationMinutes: number,
    leaseToken: string,
  ): Promise<GuestRetentionClaim[]>;

  /**
   * Renueva el lease vigente para el token dado.
   */
  renewLease(guestId: number, leaseToken: string, leaseDurationMinutes: number): Promise<boolean>;

  /**
   * Registra un intento fallido y programa el siguiente intento según backoff.
   */
  recordFailure(
    guestId: number,
    leaseToken: string,
    errorCode: string,
    nextAttemptAt: Date,
    attemptCount: number,
  ): Promise<void>;

  /**
   * Marca el job como FAILED tras agotar 10 intentos.
   */
  markFailed(guestId: number, leaseToken: string, errorCode: string): Promise<void>;

  /**
   * Anonimiza in-place nombre/email/teléfono del GuestClient y marca GuestRetention como ANONYMIZED.
   * Conserva el ID de GuestClient, sus claves foráneas y el histórico.
   */
  anonymizeGuest(guestId: number, leaseToken: string): Promise<void>;

  /**
   * Valida atómicamente lease, hold, citas activas y elegibilidad bajo lock FOR UPDATE en una sola transacción,
   * y ejecuta la anonimización in-place si y solo si todos los invariantes son válidos.
   */
  anonymizeGuestIfEligible(guestId: number, leaseToken: string): Promise<void>;

  hasActiveHold(guestId: number, tx?: TransactionContext): Promise<boolean>;

  isHoldIdActive(holdId: string, tx?: TransactionContext): Promise<boolean>;

  /**
   * Verifica si un holdId existe, pertenece exactamente al guestId indicado y sigue activo (sin RELEASE).
   */
  isHoldActiveForGuest(holdId: string, guestId: number, tx?: TransactionContext): Promise<boolean>;

  getGuestAppointmentsForCheck(guestId: number, tx?: TransactionContext): Promise<GuestAppointmentCheck[]>;

  addHoldEvent(event: CreateHoldEventInput, tx?: TransactionContext): Promise<void>;

  addJobAudit(audit: CreateJobAuditInput, tx?: TransactionContext): Promise<void>;

  reactivateFailed(guestId: number, tx?: TransactionContext): Promise<void>;

  /**
   * Reactiva transaccionalmente un job en estado FAILED:
   * verifica que el registro exista y esté en FAILED (lanza InvalidRetentionJobStateError si no lo está),
   * registra la auditoría y reinicia los contadores a PENDING.
   */
  reactivateFailedTransactionally(
    guestId: number,
    audit: CreateJobAuditInput,
    tx?: TransactionContext,
  ): Promise<void>;
}

