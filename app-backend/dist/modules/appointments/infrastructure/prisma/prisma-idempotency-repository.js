"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaIdempotencyRepository = void 0;
const prisma_transaction_context_1 = require("../../../../src/shared/database/prisma-transaction-context");
const prisma_1 = __importDefault(require("../../../../src/shared/database/prisma"));
class PrismaIdempotencyRepository {
    constructor(client = prisma_1.default) {
        this.client = client;
    }
    async claimOrTakeoverKey(input, tx) {
        const db = tx ? (0, prisma_transaction_context_1.extractPrismaClientFromContext)(tx) : this.client;
        const ttlHours = input.ttlHours ?? 24;
        const rows = await db.$queryRaw `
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
    async findCommitted(tenantId, operation, keyHash, tx) {
        const db = tx ? (0, prisma_transaction_context_1.extractPrismaClientFromContext)(tx) : this.client;
        const record = await db.guestIdempotencyRecord.findUnique({
            where: {
                tenantId_operation_keyHash: {
                    tenantId,
                    operation,
                    keyHash,
                },
            },
        });
        if (!record)
            return null;
        return {
            id: record.id,
            tenantId: record.tenantId,
            operation: record.operation,
            keyHash: record.keyHash,
            payloadHash: record.payloadHash,
            payloadHashKeyVersion: record.payloadHashKeyVersion,
            state: record.state,
            appointmentId: record.appointmentId,
            expiresAt: record.expiresAt,
        };
    }
    async completeKey(recordId, appointmentId, tx) {
        const db = tx ? (0, prisma_transaction_context_1.extractPrismaClientFromContext)(tx) : this.client;
        await db.guestIdempotencyRecord.update({
            where: { id: recordId },
            data: {
                state: "COMPLETED",
                appointmentId,
            },
        });
    }
}
exports.PrismaIdempotencyRepository = PrismaIdempotencyRepository;
