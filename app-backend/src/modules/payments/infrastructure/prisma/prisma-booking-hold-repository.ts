import { BookingHold } from "../../domain/booking-hold";
import type {
  BookingHoldRepositoryPort,
  UpdateHoldStatusCasInput,
} from "../../application/ports/booking-hold-repository.port";
import type { TransactionContext } from "@/shared/types/transaction-context";
import { extractPrismaClientFromContext } from "@/shared/database/prisma-transaction-context";
import prisma from "@/shared/database/prisma";
import type {
  BookingHold as PrismaBookingHoldModel,
  BookingHoldStatus as PrismaBookingHoldStatus,
  BookingHoldPayeeScope as PrismaBookingHoldPayeeScope,
} from "@prisma/client";

export class PrismaBookingHoldRepository implements BookingHoldRepositoryPort {
  private getDb(tx?: TransactionContext) {
    return tx ? extractPrismaClientFromContext(tx) : prisma;
  }

  async saveHold(hold: BookingHold, tx?: TransactionContext): Promise<void> {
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

        payeeScope: hold.payeeScope as PrismaBookingHoldPayeeScope,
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
        status: hold.status as PrismaBookingHoldStatus,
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

  async findHoldById(id: string, tx?: TransactionContext): Promise<BookingHold | null> {
    const db = this.getDb(tx);
    const raw = await db.bookingHold.findUnique({
      where: { id },
    });
    if (!raw) return null;
    return this.mapToDomain(raw);
  }

  async findHoldByIdempotencyKey(
    params: { tenantId?: number | null; idempotencyKey: string },
    tx?: TransactionContext,
  ): Promise<BookingHold | null> {
    const db = this.getDb(tx);
    const raw = await db.bookingHold.findFirst({
      where: {
        tenantId: params.tenantId ?? null,
        idempotencyKey: params.idempotencyKey,
      },
    });
    if (!raw) return null;
    return this.mapToDomain(raw);
  }

  async findActiveHoldForSlot(
    params: {
      professionalProfileId: number;
      startsAt: Date;
      endsAt: Date;
      excludeHoldId?: string;
    },
    tx?: TransactionContext,
  ): Promise<BookingHold | null> {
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
    if (!raw) return null;
    return this.mapToDomain(raw);
  }

  async updateHoldStatusWithCas(
    input: UpdateHoldStatusCasInput,
    tx?: TransactionContext,
  ): Promise<boolean> {
    const db = this.getDb(tx);

    const isTerminal = input.newStatus === "CONSUMED" || input.newStatus === "EXPIRED";

    const updated = await db.bookingHold.updateMany({
      where: {
        id: input.holdId,
        status: input.expectedStatus as PrismaBookingHoldStatus,
        version: input.expectedVersion,
      },
      data: {
        status: input.newStatus as PrismaBookingHoldStatus,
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
        fromStatus: input.expectedStatus as PrismaBookingHoldStatus,
        toStatus: input.newStatus as PrismaBookingHoldStatus,
        action: "STATUS_TRANSITION_CAS",
        actorType: "SYSTEM",
        actorRef: "system",
        commandId: input.commandId,
        reasonCode: input.reasonCode,
      },
    });

    return true;
  }

  private mapToDomain(row: PrismaBookingHoldModel): BookingHold {
    return BookingHold.rehydrate({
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
        currency: row.serviceCurrencySnapshot as any,
        durationMin: row.serviceDurationMinSnapshot,
        professionalName: row.professionalNameSnapshot,
        professionalLastName: row.professionalLastNameSnapshot,
        snapshotStatus: row.snapshotStatus as any,
      },
      payeeScope: row.payeeScope,
      payeeId: row.payeeId,
      tenantId: row.tenantId,
      affiliationId: row.affiliationId,
      collectionPolicy: {
        policyType: row.collectionPolicyType as any,
        precedence: row.collectionPolicyPrecedence as any,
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
