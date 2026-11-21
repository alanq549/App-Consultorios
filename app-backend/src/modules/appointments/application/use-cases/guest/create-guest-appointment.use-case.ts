import {
  IdempotencyPayloadConflictError,
  IdempotencyProcessingConflictError,
  RateLimitExceededError,
} from "@/modules/appointments/domain/appointment-errors";
import { DistributedRateLimiterPort } from "@/modules/appointments/application/ports/distributed-rate-limiter.port";
import { IdempotencyRepositoryPort } from "@/modules/appointments/application/ports/idempotency-repository.port";
import { GuestRetentionRepositoryPort } from "@/modules/appointments/application/ports/guest-retention-repository.port";
import { validateIdempotencyKey } from "@/modules/appointments/application/use-cases/idempotency/idempotency-key-validator";
import {
  computePayloadHash,
  CanonicalGuestBookingPayload,
} from "@/modules/appointments/application/use-cases/idempotency/payload-hasher";
import { calculateGuestEligibility } from "@/modules/appointments/domain/guest-retention";
import { CreateGuestAppointmentDTO, AppointmentResponseDTO } from "@/modules/appointments/appointments.dto";
import { TransactionContext, TransactionRunner } from "@/shared/types/transaction-context";
import type { ReservationLockPort } from "../../ports/reservation-lock.port";
import type { AppointmentOutboxPort } from "../../ports/appointment-outbox.port";

export interface CreateGuestAppointmentInput {
  tenantId: number;
  ip: string;
  idempotencyKeyHeader: unknown;
  data: CreateGuestAppointmentDTO;
}

export type CreateGuestAppointmentResult =
  | { type: "CREATED"; appointment: AppointmentResponseDTO }
  | { type: "REPLAY"; appointmentId: number };

export interface GuestBookingDelegate {
  book(
    tenantId: number,
    data: CreateGuestAppointmentDTO,
    tx?: TransactionContext,
  ): Promise<{ appointment: AppointmentResponseDTO; guestId: number; endsAt: Date } | null>;
}

class BookingRollbackError extends Error {
  constructor() {
    super("BOOKING_TARGET_NOT_FOUND_ROLLBACK");
    this.name = "BookingRollbackError";
  }
}

export class CreateGuestAppointmentUseCase {
  constructor(
    private readonly rateLimiter: DistributedRateLimiterPort,
    private readonly idempotencyRepo: IdempotencyRepositoryPort,
    private readonly guestRetentionRepo: GuestRetentionRepositoryPort,
    private readonly bookingDelegate: GuestBookingDelegate,
    private readonly transactionRunner: TransactionRunner,
    private readonly reservationLocks: ReservationLockPort,
    private readonly outbox: AppointmentOutboxPort,
  ) {}

  async execute(input: CreateGuestAppointmentInput): Promise<CreateGuestAppointmentResult | null> {
    const { tenantId, ip, idempotencyKeyHeader, data } = input;

    // 1. Rate limiting distribuido por IP+tenant (D0-2): 5/15 min y 20/24 h
    const rateLimitKey15m = `ratelimit:guest:${tenantId}:${ip}:15m`;
    const rateLimitKey24h = `ratelimit:guest:${tenantId}:${ip}:24h`;

    const [res15m, res24h] = await Promise.all([
      this.rateLimiter.consume(rateLimitKey15m, 5, 15 * 60),
      this.rateLimiter.consume(rateLimitKey24h, 20, 24 * 60 * 60),
    ]);

    if (!res15m.allowed) {
      throw new RateLimitExceededError(res15m.retryAfterSeconds ?? 60);
    }
    if (!res24h.allowed) {
      throw new RateLimitExceededError(res24h.retryAfterSeconds ?? 3600);
    }

    // 2. Validación de Idempotency-Key (D0-2: 32 bytes CSPRNG en base64url sin padding)
    const { keyHash } = validateIdempotencyKey(idempotencyKeyHeader);

    // 3. Serialización canónica y HMAC-SHA-256 del payload
    const canonicalPayload: CanonicalGuestBookingPayload = {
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

    const { payloadHash, version: payloadHashVersion } = computePayloadHash(canonicalPayload);

    // 4. Ejecutar claim, booking, retención y completeKey dentro de la misma transacción READ COMMITTED
    type InnerTxResult =
      | { outcome: "ACQUIRED"; appointment: AppointmentResponseDTO }
      | { outcome: "CONFLICT" };

    let txResult: InnerTxResult;

    try {
      txResult = await this.transactionRunner.run<InnerTxResult>(async (tx) => {
        const claimResult = await this.idempotencyRepo.claimOrTakeoverKey(
          {
            tenantId,
            operation: "create-guest",
            keyHash,
            payloadHash,
            payloadHashKeyVersion: payloadHashVersion,
            ttlHours: 24,
          },
          tx,
        );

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
        const eligibleAt = calculateGuestEligibility(endsAt);
        await this.guestRetentionRepo.upsertEligibility(guestId, eligibleAt, tx);
        await this.idempotencyRepo.completeKey(claimResult.recordId, appointment.id, tx);

        return { outcome: "ACQUIRED", appointment };
      });
    } catch (err) {
      if (err instanceof BookingRollbackError) {
        return null;
      }
      throw err;
    }

    if (txResult.outcome === "ACQUIRED") {
      return { type: "CREATED", appointment: txResult.appointment };
    }

    // 5. Clave ya existente: leer el registro confirmado (con sondeo breve para carreras en commit)
    let committed = await this.idempotencyRepo.findCommitted(
      tenantId,
      "create-guest",
      keyHash,
    );

    for (let attempt = 0; attempt < 3 && (!committed || committed.state === "PROCESSING"); attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 50 * (attempt + 1)));
      committed = await this.idempotencyRepo.findCommitted(
        tenantId,
        "create-guest",
        keyHash,
      );
    }

    if (!committed || committed.state === "PROCESSING") {
      throw new IdempotencyProcessingConflictError();
    }

    // Calcular hash del payload actual con la versión del registro guardado
    const expectedCurrent = computePayloadHash(canonicalPayload, committed.payloadHashKeyVersion);

    if (committed.payloadHash !== expectedCurrent.payloadHash) {
      throw new IdempotencyPayloadConflictError();
    }

    if (committed.state === "COMPLETED" && committed.appointmentId !== null) {
      return { type: "REPLAY", appointmentId: committed.appointmentId };
    }

    throw new IdempotencyProcessingConflictError();
  }
}
