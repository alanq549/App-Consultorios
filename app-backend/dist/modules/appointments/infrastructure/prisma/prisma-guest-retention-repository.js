"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaGuestRetentionRepository = void 0;
const guest_retention_1 = require("@/modules/appointments/domain/guest-retention");
const appointment_errors_1 = require("@/modules/appointments/domain/appointment-errors");
const AppError_1 = require("../../../../src/shared/errors/AppError");
const prisma_transaction_context_1 = require("../../../../src/shared/database/prisma-transaction-context");
const prisma_1 = __importDefault(require("../../../../src/shared/database/prisma"));
class PrismaGuestRetentionRepository {
    constructor(client = prisma_1.default) {
        this.client = client;
    }
    async findByGuestId(guestId, tx) {
        const db = tx ? (0, prisma_transaction_context_1.extractPrismaClientFromContext)(tx) : this.client;
        const record = await db.guestRetention.findUnique({
            where: { guestId },
        });
        if (!record)
            return null;
        return {
            id: record.id,
            guestId: record.guestId,
            eligibleAt: record.eligibleAt,
            status: record.status,
            leaseToken: record.leaseToken,
            leaseUntil: record.leaseUntil,
            attemptCount: record.attemptCount,
            nextAttemptAt: record.nextAttemptAt,
            lastAttemptAt: record.lastAttemptAt,
            lastErrorCode: record.lastErrorCode,
            anonymizedAt: record.anonymizedAt,
        };
    }
    async upsertEligibility(guestId, eligibleAt, tx) {
        const db = tx ? (0, prisma_transaction_context_1.extractPrismaClientFromContext)(tx) : this.client;
        // Operación atómica en PostgreSQL con preservación del máximo bajo bloqueo de fila (ON CONFLICT)
        if (typeof db.$executeRaw === "function") {
            await db.$executeRaw `
        INSERT INTO "GuestRetention" ("guestId", "eligibleAt", "status", "updatedAt")
        VALUES (${guestId}, ${eligibleAt}, 'PENDING'::"GuestRetentionStatus", clock_timestamp())
        ON CONFLICT ("guestId")
        DO UPDATE SET
          "eligibleAt" = CASE
            WHEN "GuestRetention"."eligibleAt" IS NULL THEN EXCLUDED."eligibleAt"
            WHEN EXCLUDED."eligibleAt" IS NULL THEN "GuestRetention"."eligibleAt"
            ELSE GREATEST("GuestRetention"."eligibleAt", EXCLUDED."eligibleAt")
          END,
          "updatedAt" = clock_timestamp()
      `;
            return;
        }
        const existing = await db.guestRetention.findUnique({
            where: { guestId },
            select: { eligibleAt: true },
        });
        if (!existing) {
            await db.guestRetention.create({
                data: {
                    guestId,
                    eligibleAt,
                    status: "PENDING",
                },
            });
        }
        else {
            // Conservar la fecha máxima entre la existente y la nueva
            const shouldUpdate = eligibleAt != null &&
                (!existing.eligibleAt || eligibleAt.getTime() > existing.eligibleAt.getTime());
            if (shouldUpdate) {
                await db.guestRetention.update({
                    where: { guestId },
                    data: {
                        eligibleAt,
                    },
                });
            }
        }
    }
    async claimBatchForAnonymization(batchSize, leaseDurationMinutes, leaseToken) {
        return this.client.$transaction(async (tx) => {
            const candidates = await tx.$queryRaw `
        SELECT "id", "guestId", "attemptCount"
        FROM "GuestRetention"
        WHERE "status" IN ('PENDING', 'LEASED')
          AND "eligibleAt" IS NOT NULL
          AND "eligibleAt" <= clock_timestamp()
          AND ("leaseUntil" IS NULL OR "leaseUntil" <= clock_timestamp())
          AND ("nextAttemptAt" IS NULL OR "nextAttemptAt" <= clock_timestamp())
        ORDER BY "eligibleAt" ASC
        LIMIT ${batchSize}
        FOR UPDATE SKIP LOCKED
      `;
            if (candidates.length === 0) {
                return [];
            }
            const ids = candidates.map((c) => c.id);
            await tx.$executeRaw `
        UPDATE "GuestRetention"
        SET "status" = 'LEASED'::"GuestRetentionStatus",
            "leaseToken" = ${leaseToken},
            "leaseUntil" = clock_timestamp() + make_interval(mins => ${leaseDurationMinutes}),
            "lastAttemptAt" = clock_timestamp(),
            "updatedAt" = clock_timestamp()
        WHERE "id" = ANY(${ids})
      `;
            const leaseUntil = new Date(Date.now() + leaseDurationMinutes * 60 * 1000);
            return candidates.map((c) => ({
                id: c.id,
                guestId: c.guestId,
                leaseToken,
                leaseUntil,
                attemptCount: c.attemptCount,
            }));
        });
    }
    async renewLease(guestId, leaseToken, leaseDurationMinutes) {
        const count = await this.client.$executeRaw `
      UPDATE "GuestRetention"
      SET "leaseUntil" = clock_timestamp() + make_interval(mins => ${leaseDurationMinutes}),
          "updatedAt" = clock_timestamp()
      WHERE "guestId" = ${guestId}
        AND "leaseToken" = ${leaseToken}
        AND "status" = 'LEASED'::"GuestRetentionStatus"
    `;
        return count > 0;
    }
    async recordFailure(guestId, leaseToken, errorCode, nextAttemptAt, attemptCount) {
        await this.client.$executeRaw `
      UPDATE "GuestRetention"
      SET "status" = 'PENDING'::"GuestRetentionStatus",
          "leaseToken" = NULL,
          "leaseUntil" = NULL,
          "lastErrorCode" = ${errorCode},
          "attemptCount" = ${attemptCount},
          "nextAttemptAt" = ${nextAttemptAt},
          "updatedAt" = clock_timestamp()
      WHERE "guestId" = ${guestId}
        AND "leaseToken" = ${leaseToken}
    `;
    }
    async markFailed(guestId, leaseToken, errorCode) {
        await this.client.$executeRaw `
      UPDATE "GuestRetention"
      SET "status" = 'FAILED'::"GuestRetentionStatus",
          "leaseToken" = NULL,
          "leaseUntil" = NULL,
          "lastErrorCode" = ${errorCode},
          "attemptCount" = 10,
          "updatedAt" = clock_timestamp()
      WHERE "guestId" = ${guestId}
        AND "leaseToken" = ${leaseToken}
    `;
    }
    async anonymizeGuest(guestId, leaseToken) {
        await this.client.$transaction(async (tx) => {
            // 1. Anonimizar in-place en GuestClient conservando su ID y relaciones
            await tx.guestClient.update({
                where: { id: guestId },
                data: {
                    name: guest_retention_1.ANONYMIZED_GUEST_NAME,
                    email: null,
                    phone: null,
                },
            });
            // 2. Marcar retención como completada
            await tx.$executeRaw `
        UPDATE "GuestRetention"
        SET "status" = 'ANONYMIZED'::"GuestRetentionStatus",
            "anonymizedAt" = clock_timestamp(),
            "leaseToken" = NULL,
            "leaseUntil" = NULL,
            "updatedAt" = clock_timestamp()
        WHERE "guestId" = ${guestId}
          AND "leaseToken" = ${leaseToken}
      `;
        });
    }
    async hasActiveHold(guestId, tx) {
        const db = tx ? (0, prisma_transaction_context_1.extractPrismaClientFromContext)(tx) : this.client;
        const result = await db.$queryRaw `
      SELECT count(*) AS "count"
      FROM "GuestRetentionHoldEvent" h
      WHERE h."guestId" = ${guestId}
        AND h."action" = 'HOLD'::"GuestRetentionHoldAction"
        AND NOT EXISTS (
          SELECT 1 FROM "GuestRetentionHoldEvent" r
          WHERE r."guestId" = h."guestId"
            AND r."holdId" = h."holdId"
            AND r."action" = 'RELEASE'::"GuestRetentionHoldAction"
            AND r."occurredAt" >= h."occurredAt"
        )
    `;
        return Number(result[0]?.count ?? 0) > 0;
    }
    async isHoldIdActive(holdId, tx) {
        const db = tx ? (0, prisma_transaction_context_1.extractPrismaClientFromContext)(tx) : this.client;
        const result = await db.$queryRaw `
      SELECT count(*) AS "count"
      FROM "GuestRetentionHoldEvent" h
      WHERE h."holdId" = ${holdId}
        AND h."action" = 'HOLD'::"GuestRetentionHoldAction"
        AND NOT EXISTS (
          SELECT 1 FROM "GuestRetentionHoldEvent" r
          WHERE r."holdId" = h."holdId"
            AND r."action" = 'RELEASE'::"GuestRetentionHoldAction"
            AND r."occurredAt" >= h."occurredAt"
        )
    `;
        return Number(result[0]?.count ?? 0) > 0;
    }
    async isHoldActiveForGuest(holdId, guestId, tx) {
        const db = tx ? (0, prisma_transaction_context_1.extractPrismaClientFromContext)(tx) : this.client;
        const result = await db.$queryRaw `
      SELECT count(*) AS "count"
      FROM "GuestRetentionHoldEvent" h
      WHERE h."holdId" = ${holdId}
        AND h."guestId" = ${guestId}
        AND h."action" = 'HOLD'::"GuestRetentionHoldAction"
        AND NOT EXISTS (
          SELECT 1 FROM "GuestRetentionHoldEvent" r
          WHERE r."holdId" = h."holdId"
            AND r."guestId" = h."guestId"
            AND r."action" = 'RELEASE'::"GuestRetentionHoldAction"
            AND r."occurredAt" >= h."occurredAt"
        )
    `;
        return Number(result[0]?.count ?? 0) > 0;
    }
    async anonymizeGuestIfEligible(guestId, leaseToken) {
        await this.client.$transaction(async (tx) => {
            // 1. Lock de la fila GuestRetention con FOR UPDATE y verificación de lease
            const candidates = await tx.$queryRaw `
        SELECT "id", "status", "leaseToken", "leaseUntil", "eligibleAt"
        FROM "GuestRetention"
        WHERE "guestId" = ${guestId}
        FOR UPDATE
      `;
            const retention = candidates[0];
            if (!retention || retention.status !== "LEASED" || retention.leaseToken !== leaseToken) {
                throw new Error("LEASE_EXPIRED_OR_INVALID");
            }
            if (retention.leaseUntil && new Date(retention.leaseUntil).getTime() <= Date.now()) {
                throw new Error("LEASE_EXPIRED_OR_INVALID");
            }
            // 2. Verificar Hold activo bajo la misma transacción
            const holdResult = await tx.$queryRaw `
        SELECT count(*) AS "count"
        FROM "GuestRetentionHoldEvent" h
        WHERE h."guestId" = ${guestId}
          AND h."action" = 'HOLD'::"GuestRetentionHoldAction"
          AND NOT EXISTS (
            SELECT 1 FROM "GuestRetentionHoldEvent" r
            WHERE r."guestId" = h."guestId"
              AND r."holdId" = h."holdId"
              AND r."action" = 'RELEASE'::"GuestRetentionHoldAction"
              AND r."occurredAt" >= h."occurredAt"
          )
      `;
            if (Number(holdResult[0]?.count ?? 0) > 0) {
                throw new appointment_errors_1.ActiveHoldPreventsAnonymizationError();
            }
            // 3. Verificar citas del guest bajo la misma transacción
            const appointments = await tx.appointment.findMany({
                where: { guestId },
                select: { id: true, status: true, endsAt: true },
            });
            const evalResult = (0, guest_retention_1.evaluateGuestAppointmentsForRetention)(appointments);
            if (!evalResult.canAnonymize) {
                if (evalResult.hasIncompleteTemporality) {
                    throw new appointment_errors_1.IncompleteTemporalityPreventsAnonymizationError();
                }
                throw new appointment_errors_1.ActiveAppointmentPreventsAnonymizationError(evalResult.reason);
            }
            if (retention.eligibleAt && new Date(retention.eligibleAt).getTime() > Date.now()) {
                throw new Error("NOT_YET_ELIGIBLE");
            }
            // 4. Todo verificado bajo lock transaccional: anonimizar in-place
            await tx.guestClient.update({
                where: { id: guestId },
                data: {
                    name: guest_retention_1.ANONYMIZED_GUEST_NAME,
                    email: null,
                    phone: null,
                },
            });
            // Limpiar PII residual en BookingHold vinculados a las citas de este guest
            const appointmentIds = appointments.map((a) => a.id);
            if (appointmentIds.length > 0) {
                const intents = await tx.paymentIntent.findMany({
                    where: { appointmentId: { in: appointmentIds } },
                    select: { bookingHoldId: true },
                });
                const holdIds = intents
                    .map((i) => i.bookingHoldId)
                    .filter((id) => id != null);
                if (holdIds.length > 0) {
                    await tx.bookingHold.updateMany({
                        where: { id: { in: holdIds } },
                        data: {
                            guestName: null,
                            guestEmail: null,
                            guestPhone: null,
                        },
                    });
                }
            }
            await tx.guestRetention.update({
                where: { guestId },
                data: {
                    status: "ANONYMIZED",
                    anonymizedAt: new Date(),
                    leaseToken: null,
                    leaseUntil: null,
                },
            });
        });
    }
    async getGuestAppointmentsForCheck(guestId, tx) {
        const db = tx ? (0, prisma_transaction_context_1.extractPrismaClientFromContext)(tx) : this.client;
        const apps = await db.appointment.findMany({
            where: { guestId },
            select: {
                id: true,
                status: true,
                endsAt: true,
            },
        });
        return apps.map((a) => ({
            id: a.id,
            status: a.status,
            endsAt: a.endsAt,
        }));
    }
    async addHoldEvent(event, txContext) {
        const executeLogic = async (db) => {
            // 1. D0-12: Lock de fila en GuestRetention con FOR UPDATE para serializar con anonimización
            const candidates = await db.$queryRaw `
        SELECT "id", "status"
        FROM "GuestRetention"
        WHERE "guestId" = ${event.guestId}
        FOR UPDATE
      `;
            if (candidates.length === 0) {
                throw new AppError_1.AppError("Registro de retención de invitado no encontrado", 404);
            }
            if (candidates[0].status === "ANONYMIZED") {
                throw new AppError_1.AppError("No se puede aplicar o liberar retención legal sobre un invitado ya anonimizado", 400);
            }
            // 2. Insertar el evento de HOLD/RELEASE bajo la misma transacción
            await db.guestRetentionHoldEvent.create({
                data: {
                    holdId: event.holdId,
                    guestId: event.guestId,
                    action: event.action,
                    actorRef: event.actorRef,
                    reasonCode: event.reasonCode,
                    reasonText: event.reasonText ?? null,
                    occurredAt: event.occurredAt ?? new Date(),
                },
            });
        };
        if (txContext) {
            const db = (0, prisma_transaction_context_1.extractPrismaClientFromContext)(txContext);
            await executeLogic(db);
        }
        else {
            await this.client.$transaction(async (tx) => {
                await executeLogic(tx);
            });
        }
    }
    async addJobAudit(audit, tx) {
        const db = tx ? (0, prisma_transaction_context_1.extractPrismaClientFromContext)(tx) : this.client;
        await db.guestRetentionJobAudit.create({
            data: {
                guestId: audit.guestId,
                action: audit.action,
                actorRef: audit.actorRef,
                reasonCode: audit.reasonCode,
                reasonText: audit.reasonText ?? null,
                occurredAt: audit.occurredAt ?? new Date(),
                previousAttemptCount: audit.previousAttemptCount,
            },
        });
    }
    async reactivateFailed(guestId, tx) {
        const db = tx ? (0, prisma_transaction_context_1.extractPrismaClientFromContext)(tx) : this.client;
        await db.guestRetention.update({
            where: { guestId },
            data: {
                status: "PENDING",
                attemptCount: 0,
                nextAttemptAt: new Date(),
                lastErrorCode: null,
                leaseToken: null,
                leaseUntil: null,
            },
        });
    }
    async reactivateFailedTransactionally(guestId, audit, txContext) {
        const executeLogic = async (db) => {
            // 1. Lock y verificar estado
            const candidates = await db.$queryRaw `
        SELECT "id", "status"
        FROM "GuestRetention"
        WHERE "guestId" = ${guestId}
        FOR UPDATE
      `;
            const record = candidates[0];
            if (!record) {
                throw new AppError_1.AppError("Registro de retención de invitado no encontrado", 404);
            }
            if (record.status !== "FAILED") {
                throw new appointment_errors_1.InvalidRetentionJobStateError(record.status);
            }
            // 2. Registrar auditoría append-only
            await db.guestRetentionJobAudit.create({
                data: {
                    guestId: audit.guestId,
                    action: audit.action,
                    actorRef: audit.actorRef,
                    reasonCode: audit.reasonCode,
                    reasonText: audit.reasonText ?? null,
                    occurredAt: audit.occurredAt ?? new Date(),
                    previousAttemptCount: audit.previousAttemptCount,
                },
            });
            // 3. Reactivar registro a PENDING
            await db.guestRetention.update({
                where: { guestId },
                data: {
                    status: "PENDING",
                    attemptCount: 0,
                    nextAttemptAt: new Date(),
                    lastErrorCode: null,
                    leaseToken: null,
                    leaseUntil: null,
                },
            });
        };
        if (txContext) {
            const db = (0, prisma_transaction_context_1.extractPrismaClientFromContext)(txContext);
            await executeLogic(db);
        }
        else {
            await this.client.$transaction(executeLogic);
        }
    }
}
exports.PrismaGuestRetentionRepository = PrismaGuestRetentionRepository;
