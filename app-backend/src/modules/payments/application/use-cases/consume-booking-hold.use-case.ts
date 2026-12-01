import { PaymentDomainError } from "../../domain/payment-errors";
import { BookingHoldStatus } from "../../domain/payment-types";
import type { BookingHoldRepositoryPort } from "../ports/booking-hold-repository.port";
import type { BookingHoldSlotLockPort } from "../ports/booking-hold-slot-lock.port";
import type { PaymentUnitOfWorkPort } from "../ports/payment-unit-of-work.port";
import type { BookingHoldAppointmentCreatorPort } from "../ports/booking-hold-appointment-creator.port";
import type { TransactionContext } from "@/shared/types/transaction-context";

export interface ConsumeBookingHoldInput {
  holdId: string;
  approvedAt: Date;
  now?: Date;
  commandId: string;
  reasonCode: string;
  /** Callback opcional ejecutado dentro de la misma transacción atómica tras consumir el hold. */
  onConsumed?: (tx: TransactionContext, appointmentId?: number) => Promise<void>;
}

export type ConsumeBookingHoldResult =
  | { success: true; status: "CONSUMED"; idempotent: boolean; appointmentId?: number }
  | {
      success: false;
      status: BookingHoldStatus;
      error:
        | "ALREADY_EXPIRED"
        | "APPROVED_AFTER_HOLD_EXPIRES"
        | "CONCILIATION_WINDOW_EXPIRED"
        | "CONCURRENCY_CONFLICT";
      reason: string;
    };

/**
 * Caso de uso: Consumo autoritativo de un BookingHold.
 * Bajo el lock pesimista compartido con Scheduling, valida que:
 * 1. approvedAt <= heldExpiresAt (el pago fue aprobado durante el TTL original de 10 min).
 * 2. now <= expiryPendingUntil (la resolución ocurre antes de cerrar la ventana de 15 min).
 * 3. Ejecuta transición CAS única a CONSUMED.
 * Si approvedAt > heldExpiresAt o ya expiró, rechaza el consumo para que el flujo
 * escale a RECONCILIATION_REQUIRED sin tomar el slot ni crear la cita.
 */
export class ConsumeBookingHoldUseCase {
  constructor(
    private readonly slotLock: BookingHoldSlotLockPort,
    private readonly holdRepository: BookingHoldRepositoryPort,
    private readonly unitOfWork: PaymentUnitOfWorkPort,
    private readonly appointmentCreator: BookingHoldAppointmentCreatorPort,
  ) {}

  async execute(input: ConsumeBookingHoldInput): Promise<ConsumeBookingHoldResult> {
    return this.unitOfWork.runInTransaction(async (tx: TransactionContext) => {
      const hold = await this.holdRepository.findHoldById(input.holdId, tx);
      if (!hold) {
        throw new PaymentDomainError(`BookingHold con ID ${input.holdId} no fue encontrado.`);
      }

      // Adquiere bloqueo pesimista compartido sobre el slot
      await this.slotLock.lockSlotForHold(hold.slot.professionalProfileId, hold.slot.serviceId, tx);

      // Idempotencia: si ya fue consumido, responde éxito idempotente
      if (hold.status === "CONSUMED") {
        return { success: true, status: "CONSUMED", idempotent: true };
      }

      // Si ya expiró formalmente, no puede consumirse
      if (hold.status === "EXPIRED") {
        return {
          success: false,
          status: "EXPIRED",
          error: "ALREADY_EXPIRED",
          reason: "El hold ya ha expirado formalmente y liberó el slot.",
        };
      }

      const now = input.now ?? new Date();

      // Invariante D-PAY-2: approvedAt debe ser <= heldExpiresAt
      if (input.approvedAt.getTime() > hold.heldExpiresAt.getTime()) {
        return {
          success: false,
          status: hold.status,
          error: "APPROVED_AFTER_HOLD_EXPIRES",
          reason: `El pago fue aprobado tardíamente (${input.approvedAt.toISOString()}) posterior al vencimiento del hold (${hold.heldExpiresAt.toISOString()}).`,
        };
      }

      // Invariante D-PAY-2: la resolución debe ocurrir antes de que venza la ventana de conciliación
      if (now.getTime() > hold.expiryPendingUntil.getTime()) {
        return {
          success: false,
          status: hold.status,
          error: "CONCILIATION_WINDOW_EXPIRED",
          reason: `La resolución llegó fuera de la ventana total de conciliación (${hold.expiryPendingUntil.toISOString()}).`,
        };
      }

      // Ejecuta CAS atómico hacia CONSUMED
      const casSuccess = await this.holdRepository.updateHoldStatusWithCas(
        {
          holdId: hold.id,
          expectedStatus: hold.status,
          expectedVersion: hold.version,
          newStatus: "CONSUMED",
          consumedAt: now,
          commandId: input.commandId,
          reasonCode: input.reasonCode,
        },
        tx,
      );

      if (!casSuccess) {
        return {
          success: false,
          status: hold.status,
          error: "CONCURRENCY_CONFLICT",
          reason: "Conflicto de concurrencia: el estado o versión del hold cambió concurrentemente.",
        };
      }

      const { appointmentId } = await this.appointmentCreator.createFromConsumedHold(hold, tx);

      if (input.onConsumed) {
        await input.onConsumed(tx, appointmentId);
      }

      return { success: true, status: "CONSUMED", idempotent: false, appointmentId };
    });
  }
}
