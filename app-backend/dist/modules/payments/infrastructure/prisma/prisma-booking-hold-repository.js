"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaBookingHoldRepository = void 0;
const booking_hold_1 = require("../../domain/booking-hold");
const prisma_transaction_context_1 = require("../../../../src/shared/database/prisma-transaction-context");
const prisma_1 = __importDefault(require("../../../../src/shared/database/prisma"));
class PrismaBookingHoldRepository {
    getDb(tx) {
        return tx ? (0, prisma_transaction_context_1.extractPrismaClientFromContext)(tx) : prisma_1.default;
    }
    async saveHold(hold, tx) {
        const db = this.getDb(tx);
        await db.bookingHold.create({
            data: {
                id: hold.id,
                professionalProfileId: hold.slot.professionalProfileId,
                serviceId: hold.slot.serviceId,
                civilDate: hold.slot.civilDate,
                appointmentDate: hold.slot.appointmentDate,
                startMin: hold.slot.startMin,
                endMin: hold.slot.endMin,
                timeZone: hold.slot.timeZone,
                startsAt: hold.slot.startsAt,
                endsAt: hold.slot.endsAt,
                serviceNameSnapshot: hold.commercialSnapshot.serviceName,
                serviceDescriptionSnapshot: hold.commercialSnapshot.serviceDescription,
                servicePriceSnapshot: hold.commercialSnapshot.price,
                serviceCurrencySnapshot: hold.commercialSnapshot.currency,
                serviceDurationMinSnapshot: hold.commercialSnapshot.durationMin,
                professionalNameSnapshot: hold.commercialSnapshot.professionalName ?? null,
                professionalLastNameSnapshot: hold.commercialSnapshot.professionalLastName ?? null,
                snapshotStatus: hold.commercialSnapshot.snapshotStatus,
                payeeScope: hold.payeeScope,
                payeeId: hold.payeeId,
                tenantId: hold.tenantId,
                affiliationId: hold.affiliationId,
                collectionPolicyType: hold.collectionPolicy.policyType,
                collectionPolicyPrecedence: hold.collectionPolicy.precedence,
                collectionPolicyVersion: hold.collectionPolicy.policyVersion,
                collectionAccountId: hold.collectionPolicy.collectionAccountId,
                collectionEffectiveFrom: hold.collectionPolicy.effectiveFrom,
                collectionEffectiveTo: hold.collectionPolicy.effectiveTo,
                collectionApprovedByActor: hold.collectionPolicy.approvedByActorRef,
                clientUserId: hold.clientUserId,
                guestName: hold.guestIdentity?.name ?? null,
                guestEmail: hold.guestIdentity?.email ?? null,
                guestPhone: hold.guestIdentity?.phone ?? null,
                guestAccessTokenHash: hold.guestAccessTokenHash,
                idempotencyKey: hold.idempotencyKey,
                status: hold.status,
                heldExpiresAt: hold.heldExpiresAt,
                expiryPendingUntil: hold.expiryPendingUntil,
                consumedAt: hold.consumedAt,
                releasedAt: hold.releasedAt,
                version: hold.version,
                createdAt: hold.createdAt,
                updatedAt: hold.updatedAt,
            },
        });
    }
    async findHoldById(id, tx) {
        const db = this.getDb(tx);
        const raw = await db.bookingHold.findUnique({
            where: { id },
        });
        if (!raw)
            return null;
        return this.mapToDomain(raw);
    }
    async findHoldByIdempotencyKey(params, tx) {
        const db = this.getDb(tx);
        const raw = await db.bookingHold.findFirst({
            where: {
                tenantId: params.tenantId ?? null,
                idempotencyKey: params.idempotencyKey,
            },
        });
        if (!raw)
            return null;
        return this.mapToDomain(raw);
    }
    async findActiveHoldForSlot(params, tx) {
        const db = this.getDb(tx);
        const raw = await db.bookingHold.findFirst({
            where: {
                professionalProfileId: params.professionalProfileId,
                status: { in: ["HELD", "EXPIRY_PENDING"] },
                id: params.excludeHoldId ? { not: params.excludeHoldId } : undefined,
                startsAt: { lt: params.endsAt },
                endsAt: { gt: params.startsAt },
            },
        });
        if (!raw)
            return null;
        return this.mapToDomain(raw);
    }
    async updateHoldStatusWithCas(input, tx) {
        const db = this.getDb(tx);
        const isTerminal = input.newStatus === "CONSUMED" || input.newStatus === "EXPIRED";
        const updated = await db.bookingHold.updateMany({
            where: {
                id: input.holdId,
                status: input.expectedStatus,
                version: input.expectedVersion,
            },
            data: {
                status: input.newStatus,
                consumedAt: input.consumedAt,
                releasedAt: input.releasedAt,
                version: { increment: 1 },
                // Limpieza de PII al alcanzar estados terminales (D-PAY retención y privacidad)
                ...(isTerminal
                    ? {
                        guestName: null,
                        guestEmail: null,
                        guestPhone: null,
                    }
                    : {}),
            },
        });
        if (updated.count === 0) {
            return false;
        }
        // Registrar auditoría append-only en la misma transacción
        await db.bookingHoldTransition.create({
            data: {
                holdId: input.holdId,
                fromStatus: input.expectedStatus,
                toStatus: input.newStatus,
                action: "STATUS_TRANSITION_CAS",
                actorType: "SYSTEM",
                actorRef: "system",
                commandId: input.commandId,
                reasonCode: input.reasonCode,
            },
        });
        return true;
    }
    mapToDomain(row) {
        return booking_hold_1.BookingHold.rehydrate({
            id: row.id,
            slot: {
                professionalProfileId: row.professionalProfileId,
                serviceId: row.serviceId,
                civilDate: row.civilDate,
                appointmentDate: row.appointmentDate,
                startMin: row.startMin,
                endMin: row.endMin,
                timeZone: row.timeZone,
                startsAt: row.startsAt,
                endsAt: row.endsAt,
            },
            commercialSnapshot: {
                serviceName: row.serviceNameSnapshot,
                serviceDescription: row.serviceDescriptionSnapshot,
                price: row.servicePriceSnapshot.toFixed(2),
                currency: row.serviceCurrencySnapshot,
                durationMin: row.serviceDurationMinSnapshot,
                professionalName: row.professionalNameSnapshot,
                professionalLastName: row.professionalLastNameSnapshot,
                snapshotStatus: row.snapshotStatus,
            },
            payeeScope: row.payeeScope,
            payeeId: row.payeeId,
            tenantId: row.tenantId,
            affiliationId: row.affiliationId,
            collectionPolicy: {
                policyType: row.collectionPolicyType,
                precedence: row.collectionPolicyPrecedence,
                policyVersion: row.collectionPolicyVersion,
                collectionAccountId: row.collectionAccountId,
                effectiveFrom: row.collectionEffectiveFrom,
                effectiveTo: row.collectionEffectiveTo,
                approvedByActorRef: row.collectionApprovedByActor,
            },
            clientUserId: row.clientUserId,
            guestIdentity: row.guestName
                ? {
                    name: row.guestName,
                    email: row.guestEmail,
                    phone: row.guestPhone,
                }
                : null,
            guestAccessTokenHash: row.guestAccessTokenHash,
            idempotencyKey: row.idempotencyKey ?? undefined,
            status: row.status,
            heldExpiresAt: row.heldExpiresAt,
            expiryPendingUntil: row.expiryPendingUntil,
            consumedAt: row.consumedAt,
            releasedAt: row.releasedAt,
            version: row.version,
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
        });
    }
}
exports.PrismaBookingHoldRepository = PrismaBookingHoldRepository;
