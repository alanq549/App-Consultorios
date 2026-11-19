import {
  ClaimKeyInput,
  ClaimKeyResult,
  CommittedIdempotencyRecord,
  IdempotencyRepositoryPort,
} from "@/modules/appointments/application/ports/idempotency-repository.port";
import { TransactionContext } from "@/shared/types/transaction-context";
import { extractPrismaClientFromContext } from "@/shared/database/prisma-transaction-context";
import prisma from "@/shared/database/prisma";

export class PrismaIdempotencyRepository implements IdempotencyRepositoryPort {
  constructor(private readonly client: typeof prisma = prisma) {}

  async claimOrTakeoverKey(
    input: ClaimKeyInput,
    tx?: TransactionContext,
  ): Promise<ClaimKeyResult> {
    const db = tx ? extractPrismaClientFromContext(tx) : this.client;
    const ttlHours = input.ttlHours ?? 24;

    const rows = await db.$queryRaw<Array<{ id: number }>>`
      INSERT INTO "GuestIdempotencyRecord" (
        "tenantId",
        "operation",
        "keyHash",
        "payloadHash",
        "payloadHashKeyVersion",
        "state",
        "expiresAt",
        "createdAt",
        "updatedAt"
      )
      VALUES (
        ${input.tenantId},
        ${input.operation},
        ${input.keyHash},
        ${input.payloadHash},
        ${input.payloadHashKeyVersion},
        'PROCESSING'::"GuestIdempotencyState",
        clock_timestamp() + make_interval(hours => ${ttlHours}::int),
        clock_timestamp(),
        clock_timestamp()
      )
      ON CONFLICT ("tenantId", "operation", "keyHash")
      DO UPDATE SET
        "payloadHash" = EXCLUDED."payloadHash",
        "payloadHashKeyVersion" = EXCLUDED."payloadHashKeyVersion",
        "state" = 'PROCESSING'::"GuestIdempotencyState",
        "appointmentId" = NULL,
        "expiresAt" = clock_timestamp() + make_interval(hours => ${ttlHours}::int),
        "updatedAt" = clock_timestamp()
      WHERE "GuestIdempotencyRecord"."expiresAt" <= clock_timestamp()
      RETURNING "id"
    `;

    if (rows.length > 0) {
      return { outcome: "ACQUIRED", recordId: rows[0].id };
    }

    return { outcome: "CONFLICT" };
  }

  async findCommitted(
    tenantId: number,
    operation: string,
    keyHash: string,
    tx?: TransactionContext,
  ): Promise<CommittedIdempotencyRecord | null> {
    const db = tx ? extractPrismaClientFromContext(tx) : this.client;
    const record = await db.guestIdempotencyRecord.findUnique({
      where: {
        tenantId_operation_keyHash: {
          tenantId,
          operation,
          keyHash,
        },
      },
    });

    if (!record) return null;

    return {
      id: record.id,
      tenantId: record.tenantId,
      operation: record.operation,
      keyHash: record.keyHash,
      payloadHash: record.payloadHash,
      payloadHashKeyVersion: record.payloadHashKeyVersion,
      state: record.state as "PROCESSING" | "COMPLETED",
      appointmentId: record.appointmentId,
      expiresAt: record.expiresAt,
    };
  }

  async completeKey(
    recordId: number,
    appointmentId: number,
    tx?: TransactionContext,
  ): Promise<void> {
    const db = tx ? extractPrismaClientFromContext(tx) : this.client;
    await db.guestIdempotencyRecord.update({
      where: { id: recordId },
      data: {
        state: "COMPLETED",
        appointmentId,
      },
    });
  }
}
