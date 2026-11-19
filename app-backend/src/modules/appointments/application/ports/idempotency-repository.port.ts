import { TransactionContext } from "@/shared/types/transaction-context";

export interface ClaimKeyInput {
  tenantId: number;
  operation: string;
  keyHash: string;
  payloadHash: string;
  payloadHashKeyVersion: number;
  ttlHours?: number;
}

export type ClaimKeyResult =
  | { outcome: "ACQUIRED"; recordId: number }
  | { outcome: "CONFLICT" };

export interface CommittedIdempotencyRecord {
  id: number;
  tenantId: number;
  operation: string;
  keyHash: string;
  payloadHash: string;
  payloadHashKeyVersion: number;
  state: "PROCESSING" | "COMPLETED";
  appointmentId: number | null;
  expiresAt: Date;
}

export interface IdempotencyRepositoryPort {
  /**
   * Intenta insertar el registro de idempotencia o reclamar uno expirado mediante takeover atómico
   * bajo PostgreSQL `READ COMMITTED` usando el reloj de la base de datos:
   * `INSERT ... ON CONFLICT DO UPDATE ... WHERE expiresAt <= clock_timestamp() RETURNING id`
   */
  claimOrTakeoverKey(
    input: ClaimKeyInput,
    tx?: TransactionContext,
  ): Promise<ClaimKeyResult>;

  /**
   * Lee el registro de idempotencia confirmado en una sentencia independiente.
   */
  findCommitted(
    tenantId: number,
    operation: string,
    keyHash: string,
    tx?: TransactionContext,
  ): Promise<CommittedIdempotencyRecord | null>;

  /**
   * Marca el registro como COMPLETED y asocia el appointmentId generado dentro de la misma transacción.
   */
  completeKey(
    recordId: number,
    appointmentId: number,
    tx?: TransactionContext,
  ): Promise<void>;
}

