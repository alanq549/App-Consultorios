"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CreateGuestAppointmentUseCase = void 0;
const appointment_errors_1 = require("@/modules/appointments/domain/appointment-errors");
const idempotency_key_validator_1 = require("@/modules/appointments/application/use-cases/idempotency/idempotency-key-validator");
const payload_hasher_1 = require("@/modules/appointments/application/use-cases/idempotency/payload-hasher");
const guest_retention_1 = require("@/modules/appointments/domain/guest-retention");
class BookingRollbackError extends Error {
    constructor() {
        super("BOOKING_TARGET_NOT_FOUND_ROLLBACK");
        this.name = "BookingRollbackError";
    }
}
class CreateGuestAppointmentUseCase {
    constructor(rateLimiter, idempotencyRepo, guestRetentionRepo, bookingDelegate, transactionRunner, reservationLocks, outbox) {
        this.rateLimiter = rateLimiter;
        this.idempotencyRepo = idempotencyRepo;
        this.guestRetentionRepo = guestRetentionRepo;
        this.bookingDelegate = bookingDelegate;
        this.transactionRunner = transactionRunner;
        this.reservationLocks = reservationLocks;
        this.outbox = outbox;
    }
    async execute(input) {
        const { tenantId, ip, idempotencyKeyHeader, data } = input;
        // 1. Rate limiting distribuido por IP+tenant (D0-2): 5/15 min y 20/24 h
        const rateLimitKey15m = `ratelimit:guest:${tenantId}:${ip}:15m`;
        const rateLimitKey24h = `ratelimit:guest:${tenantId}:${ip}:24h`;
        const [res15m, res24h] = await Promise.all([
            this.rateLimiter.consume(rateLimitKey15m, 5, 15 * 60),
            this.rateLimiter.consume(rateLimitKey24h, 20, 24 * 60 * 60),
        ]);
        if (!res15m.allowed) {
            throw new appointment_errors_1.RateLimitExceededError(res15m.retryAfterSeconds ?? 60);
        }
        if (!res24h.allowed) {
            throw new appointment_errors_1.RateLimitExceededError(res24h.retryAfterSeconds ?? 3600);
        }
        // 2. Validación de Idempotency-Key (D0-2: 32 bytes CSPRNG en base64url sin padding)
        const { keyHash } = (0, idempotency_key_validator_1.validateIdempotencyKey)(idempotencyKeyHeader);
        // 3. Serialización canónica y HMAC-SHA-256 del payload
        const canonicalPayload = {
            tenantId,
            operation: "create-guest",
            professionalProfileId: data.professionalProfileId,
            serviceId: data.serviceId,
            date: data.date,
            startMin: data.startMin,
            notes: data.notes ?? null,
            guestName: data.guestName,
            guestEmail: data.guestEmail ?? null,
            guestPhone: data.guestPhone ?? null,
        };
        const { payloadHash, version: payloadHashVersion } = (0, payload_hasher_1.computePayloadHash)(canonicalPayload);
        let txResult;
        try {
            txResult = await this.transactionRunner.run(async (tx) => {
                const claimResult = await this.idempotencyRepo.claimOrTakeoverKey({
                    tenantId,
                    operation: "create-guest",
                    keyHash,
                    payloadHash,
                    payloadHashKeyVersion: payloadHashVersion,
                    ttlHours: 24,
                }, tx);
                if (claimResult.outcome === "CONFLICT") {
                    return { outcome: "CONFLICT" };
                }
                // Lock profile before Catalog service before either aggregate is read by the booking port.
                await this.reservationLocks.lockForBooking(data.professionalProfileId, data.serviceId, tx);
                const bookingResult = await this.bookingDelegate.book(tenantId, data, tx);
                if (!bookingResult) {
                    // Si el booking no procede (ej. 404 perfil/oferta inválida), forzar rollback
                    // para revertir el claim y no dejar la clave en PROCESSING huérfana.
                    throw new BookingRollbackError();
                }
                const { appointment, guestId, endsAt } = bookingResult;
                await this.outbox.enqueueCreated({
                    appointmentId: appointment.id,
                    clientUserId: null,
                    professionalUserId: appointment.professional.user.id,
                }, tx);
                const eligibleAt = (0, guest_retention_1.calculateGuestEligibility)(endsAt);
                await this.guestRetentionRepo.upsertEligibility(guestId, eligibleAt, tx);
                await this.idempotencyRepo.completeKey(claimResult.recordId, appointment.id, tx);
                return { outcome: "ACQUIRED", appointment };
            });
        }
        catch (err) {
            if (err instanceof BookingRollbackError) {
                return null;
            }
            throw err;
        }
        if (txResult.outcome === "ACQUIRED") {
            return { type: "CREATED", appointment: txResult.appointment };
        }
        // 5. Clave ya existente: leer el registro confirmado (con sondeo breve para carreras en commit)
        let committed = await this.idempotencyRepo.findCommitted(tenantId, "create-guest", keyHash);
        for (let attempt = 0; attempt < 3 && (!committed || committed.state === "PROCESSING"); attempt++) {
            await new Promise((resolve) => setTimeout(resolve, 50 * (attempt + 1)));
            committed = await this.idempotencyRepo.findCommitted(tenantId, "create-guest", keyHash);
        }
        if (!committed || committed.state === "PROCESSING") {
            throw new appointment_errors_1.IdempotencyProcessingConflictError();
        }
        // Calcular hash del payload actual con la versión del registro guardado
        const expectedCurrent = (0, payload_hasher_1.computePayloadHash)(canonicalPayload, committed.payloadHashKeyVersion);
        if (committed.payloadHash !== expectedCurrent.payloadHash) {
            throw new appointment_errors_1.IdempotencyPayloadConflictError();
        }
        if (committed.state === "COMPLETED" && committed.appointmentId !== null) {
            return { type: "REPLAY", appointmentId: committed.appointmentId };
        }
        throw new appointment_errors_1.IdempotencyProcessingConflictError();
    }
}
exports.CreateGuestAppointmentUseCase = CreateGuestAppointmentUseCase;
