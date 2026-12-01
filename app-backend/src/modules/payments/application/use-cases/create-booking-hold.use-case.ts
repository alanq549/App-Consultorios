import { randomUUID } from "node:crypto";
import { BookingHold } from "../../domain/booking-hold";
import {
  BookingHoldSlotOccupiedError,
  PaymentDomainError,
  PayeeNotConfiguredError,
} from "../../domain/payment-errors";
import {
  BookingHoldCommercialSnapshot,
  BookingHoldGuestIdentity,
  BookingHoldSlot,
  CollectionPolicySnapshot,
  PayeeScope,
} from "../../domain/payment-types";
import type { BookingHoldRepositoryPort } from "../ports/booking-hold-repository.port";
import type { BookingHoldSlotLockPort } from "../ports/booking-hold-slot-lock.port";
import type { BookingHoldSlotValidatorPort } from "../ports/booking-hold-slot-validator.port";
import type { CatalogReaderPort } from "../ports/catalog-reader.port";
import type { ProfessionalTimeZoneReaderPort } from "../ports/professional-time-zone-reader.port";
import type { PaymentUnitOfWorkPort } from "../ports/payment-unit-of-work.port";
import type { PayeePaymentConfigurationPort } from "../ports/payee-payment-configuration.port";
import type { TransactionContext } from "@/shared/types/transaction-context";
import {
  civilDateToUtcMidnight,
  parseCivilDate,
  resolveZonedInstant,
} from "@/shared/time/zoned-datetime";

export interface CreateBookingHoldInput {
  professionalProfileId: number;
  serviceId: number;
  date: string; // YYYY-MM-DD
  startMin: number;
  tenantId: number;
  clientUserId?: number | null;
  guestIdentity?: BookingHoldGuestIdentity | null;
  guestAccessTokenHash?: string | null;
  idempotencyKey?: string;
  now?: Date;
}

/**
 * Caso de uso: Creación de reserva temporal (BookingHold).
 *
 * Seguridad y autorización:
 * - El cliente NUNCA aporta precio, moneda, snapshots comerciales, receptor ni política.
 * - Todos los términos se resuelven en el servidor desde Catalog y configuración aprobada.
 * - Ejecuta bajo el bloqueo pesimista compartido con Scheduling/Appointments (ProfessionalProfile y Service).
 * - Maneja repetición idempotente segura si se suministra idempotencyKey.
 */
export class CreateBookingHoldUseCase {
  constructor(
    private readonly slotLock: BookingHoldSlotLockPort,
    private readonly catalogReader: CatalogReaderPort,
    private readonly timeZoneReader: ProfessionalTimeZoneReaderPort,
    private readonly slotValidator: BookingHoldSlotValidatorPort,
    private readonly holdRepository: BookingHoldRepositoryPort,
    private readonly unitOfWork: PaymentUnitOfWorkPort,
    private readonly payeePaymentConfig?: PayeePaymentConfigurationPort,
  ) {}

  async execute(input: CreateBookingHoldInput): Promise<BookingHold> {
    try {
      return await this.unitOfWork.runInTransaction(async (tx: TransactionContext) => {
      // 1. Manejo de idempotencia antes de bloquear o crear
      if (input.idempotencyKey) {
        const existing = await this.holdRepository.findHoldByIdempotencyKey(
          { tenantId: input.tenantId, idempotencyKey: input.idempotencyKey },
          tx,
        );

        if (existing) {
          // Si los parámetros coinciden exactamente, devolver el hold existente (repetición idempotente)
          if (this.matchesFingerprint(existing, input)) {
            return existing;
          }

          throw new PaymentDomainError(
            `La clave de idempotencia '${input.idempotencyKey}' ya fue utilizada previamente con parámetros de reserva diferentes.`,
          );
        }
      }

      // 2. Bloqueo pesimista compartido (ProfessionalProfile y Service)
      await this.slotLock.lockSlotForHold(input.professionalProfileId, input.serviceId, tx);

      // 3. Resolución segura de la oferta desde Catalog (términos inmutables autoritativos)
      const bookableService = await this.catalogReader.getBookableService(
        input.serviceId,
        input.professionalProfileId,
        input.tenantId,
        tx,
      );

      if (!bookableService) {
        throw new PaymentDomainError(
          "El servicio solicitado no existe, no está activo o no pertenece al profesional en este consultorio.",
        );
      }

      // 4. Resolución de zona horaria, snapshot de profesional y cálculo estricto de instantes
      const profSnapshot = this.timeZoneReader.getProfessionalSnapshot
        ? await this.timeZoneReader.getProfessionalSnapshot(input.professionalProfileId, tx)
        : null;
      const timeZone =
        profSnapshot?.timeZone ??
        (await this.timeZoneReader.getTimeZone(input.professionalProfileId, tx));

      const civil = parseCivilDate(input.date);
      const appointmentDate = civilDateToUtcMidnight(civil);
      const startMin = input.startMin;
      const endMin = input.startMin + bookableService.durationMin;

      const startsAt = resolveZonedInstant(civil, startMin, timeZone);
      const endsAt = new Date(
        startsAt.getTime() + bookableService.durationMin * 60 * 1000,
      );

      const now = input.now ?? new Date();
      if (startsAt.getTime() <= now.getTime()) {
        throw new PaymentDomainError("No se pueden crear retenciones de horario en el pasado.");
      }

      // 5. Construcción del slot y del snapshot comercial resuelto en servidor
      const slot: BookingHoldSlot = {
        professionalProfileId: input.professionalProfileId,
        serviceId: input.serviceId,
        civilDate: input.date,
        appointmentDate,
        startMin,
        endMin,
        timeZone,
        startsAt,
        endsAt,
      };

      const commercialSnapshot: BookingHoldCommercialSnapshot = {
        serviceName: bookableService.name,
        serviceDescription: bookableService.description,
        price: bookableService.price,
        currency: bookableService.currency,
        durationMin: bookableService.durationMin,
        professionalName: profSnapshot?.name ?? null,
        professionalLastName: profSnapshot?.lastName ?? null,
        snapshotStatus: "VERIFIED",
      };

      // 6. Resolución server-side de Payee y Collection Policy (D-PAY-1 / D-PAY-13)
      //
      // Cuando el puerto de configuración está disponible:
      //   - Si implementa resolveCollectionPolicy, resuelve por precedencia D-PAY-13
      //     (OFFERING > AFFILIATION_PROFESSIONAL > TENANT), soportando tanto TENANT_COLLECTS
      //     como PROFESSIONAL_COLLECTS.
      //   - Si solo implementa resolvePayeeConnection (mocks simples), resuelve conexión TENANT.
      //   - Si no existe política/conexión aprobada, rechaza con PayeeNotConfiguredError.
      let payeeScope: PayeeScope = "TENANT";
      let payeeId = input.tenantId;
      let collectionPolicy: CollectionPolicySnapshot;

      if (this.payeePaymentConfig) {
        const environment = process.env.NODE_ENV === "production" ? "PRODUCTION" : "TEST";

        if (this.payeePaymentConfig.resolveCollectionPolicy) {
          const resolved = await this.payeePaymentConfig.resolveCollectionPolicy({
            tenantId: input.tenantId,
            serviceId: input.serviceId,
            professionalProfileId: input.professionalProfileId,
            affiliationId: bookableService.affiliationId,
            provider: "MERCADO_PAGO",
            environment,
            now,
          });

          if (!resolved) {
            throw new PayeeNotConfiguredError("TENANT", input.tenantId, "MERCADO_PAGO");
          }

          payeeScope = resolved.payeeScope;
          payeeId = resolved.payeeId;
          collectionPolicy = resolved.collectionPolicy;
        } else {
          const connection = await this.payeePaymentConfig.resolvePayeeConnection(
            "TENANT",
            input.tenantId,
            "MERCADO_PAGO",
            environment,
          );

          if (!connection) {
            throw new PayeeNotConfiguredError("TENANT", input.tenantId, "MERCADO_PAGO");
          }

          payeeScope = connection.payeeScope;
          payeeId = connection.payeeId;
          collectionPolicy = {
            policyType:
              connection.payeeScope === "PROFESSIONAL"
                ? "PROFESSIONAL_COLLECTS"
                : "TENANT_COLLECTS",
            precedence: "TENANT",
            policyVersion: 1,
            collectionAccountId: connection.merchantId,
            effectiveFrom: now,
          };
        }
      } else {
        // Sin puerto configurado: únicamente para pruebas unitarias aisladas del caso de uso
        collectionPolicy = {
          policyType: "TENANT_COLLECTS",
          precedence: "NONE",
          policyVersion: 0,
          collectionAccountId: `tenant-${input.tenantId}-no-gateway`,
          effectiveFrom: now,
        };
      }

      // 7. Validación de disponibilidad y horario con Scheduling
      await this.slotValidator.validateSlot(slot, tx);

      // 8. Comprobación de invariante: no solapamiento con holds activos
      const existingHold = await this.holdRepository.findActiveHoldForSlot(
        {
          professionalProfileId: input.professionalProfileId,
          startsAt: slot.startsAt,
          endsAt: slot.endsAt,
        },
        tx,
      );

      if (existingHold) {
        // Si el hold activo existente coincide en clave de idempotencia, validar fingerprint
        if (input.idempotencyKey && existingHold.idempotencyKey === input.idempotencyKey) {
          if (this.matchesFingerprint(existingHold, input)) {
            return existingHold;
          }

          throw new PaymentDomainError(
            `La clave de idempotencia '${input.idempotencyKey}' ya fue utilizada con parámetros de reserva diferentes (conflicto concurrente de solapamiento).`,
          );
        }

        throw new BookingHoldSlotOccupiedError(
          `El horario solicitado ya se encuentra reservado por el hold activo ${existingHold.id}.`,
        );
      }

      // 9. Instanciación y congelación del dominio
      const holdId = randomUUID();
      const hold = BookingHold.create({
        id: holdId,
        slot,
        commercialSnapshot,
        payeeScope,
        payeeId,
        tenantId: input.tenantId,
        affiliationId: bookableService.affiliationId,
        collectionPolicy,
        clientUserId: input.clientUserId,
        guestIdentity: input.guestIdentity,
        guestAccessTokenHash: input.guestAccessTokenHash,
        idempotencyKey: input.idempotencyKey,
        now,
      });

      // 10. Persistencia estrictamente create-only (nunca sobrescribe)
      await this.holdRepository.saveHold(hold, tx);

      return hold;
    });
    } catch (err: unknown) {
      // Si dos solicitudes concurrentes con la misma idempotencyKey pasan el check de
      // idempotencia y llegan aquí simultáneamente, una chocará con el índice único de BD (P2002).
      // Capturamos fuera de la transacción abortada para recargar el hold persistido de forma segura.
      const isUniqueViolation =
        err instanceof Error &&
        "code" in (err as any) &&
        (err as any).code === "P2002";

      if (isUniqueViolation && input.idempotencyKey) {
        const persisted = await this.holdRepository.findHoldByIdempotencyKey(
          { tenantId: input.tenantId, idempotencyKey: input.idempotencyKey },
        );

        if (persisted && this.matchesFingerprint(persisted, input)) {
          return persisted;
        }

        throw new PaymentDomainError(
          `La clave de idempotencia '${input.idempotencyKey}' ya fue utilizada con parámetros de reserva diferentes (colisión concurrente).`,
        );
      }

      throw err;
    }
  }

  private matchesFingerprint(hold: BookingHold, input: CreateBookingHoldInput): boolean {
    const slotMatches =
      hold.slot.professionalProfileId === input.professionalProfileId &&
      hold.slot.serviceId === input.serviceId &&
      hold.slot.civilDate === input.date &&
      hold.slot.startMin === input.startMin;

    if (!slotMatches) return false;

    // Verificar identidad del participante (usuario registrado vs guest)
    const inputClientUserId = input.clientUserId ?? null;
    const holdClientUserId = hold.clientUserId ?? null;
    if (inputClientUserId !== holdClientUserId) {
      return false;
    }

    // Para reservas guest, validar que la identidad del invitado coincida exactamente
    if (inputClientUserId === null) {
      if (hold.guestIdentity) {
        const inputGuestName = input.guestIdentity?.name?.trim() ?? null;
        const holdGuestName = hold.guestIdentity.name.trim();
        if (inputGuestName !== holdGuestName) {
          return false;
        }

        const inputGuestEmail = input.guestIdentity?.email?.trim().toLowerCase() ?? null;
        const holdGuestEmail = hold.guestIdentity.email?.trim().toLowerCase() ?? null;
        if (inputGuestEmail !== holdGuestEmail) {
          return false;
        }

        const inputGuestPhone = input.guestIdentity?.phone?.trim() ?? null;
        const holdGuestPhone = hold.guestIdentity.phone?.trim() ?? null;
        if (inputGuestPhone !== holdGuestPhone) {
          return false;
        }
      }
    }

    return true;
  }
}
