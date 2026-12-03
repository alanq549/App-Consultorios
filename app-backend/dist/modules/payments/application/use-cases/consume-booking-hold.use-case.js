"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ConsumeBookingHoldUseCase = void 0;
const payment_errors_1 = require("../../domain/payment-errors");
/**
 * Caso de uso: Consumo autoritativo de un BookingHold.
 * Bajo el lock pesimista compartido con Scheduling, valida que:
 * 1. approvedAt <= heldExpiresAt (el pago fue aprobado durante el TTL original de 10 min).
 * 2. now <= expiryPendingUntil (la resolución ocurre antes de cerrar la ventana de 15 min).
 * 3. Ejecuta transición CAS única a CONSUMED.
 * Si approvedAt > heldExpiresAt o ya expiró, rechaza el consumo para que el flujo
 * escale a RECONCILIATION_REQUIRED sin tomar el slot ni crear la cita.
 */
class ConsumeBookingHoldUseCase {
    constructor(slotLock, holdRepository, unitOfWork, appointmentCreator) {
        this.slotLock = slotLock;
        this.holdRepository = holdRepository;
        this.unitOfWork = unitOfWork;
        this.appointmentCreator = appointmentCreator;
    }
    async execute(input) {
        return this.unitOfWork.runInTransaction(async (tx) => {
            const hold = await this.holdRepository.findHoldById(input.holdId, tx);
            if (!hold) {
                throw new payment_errors_1.PaymentDomainError(`BookingHold con ID ${input.holdId} no fue encontrado.`);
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
            const casSuccess = await this.holdRepository.updateHoldStatusWithCas({
                holdId: hold.id,
                expectedStatus: hold.status,
                expectedVersion: hold.version,
                newStatus: "CONSUMED",
                consumedAt: now,
                commandId: input.commandId,
                reasonCode: input.reasonCode,
            }, tx);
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
exports.ConsumeBookingHoldUseCase = ConsumeBookingHoldUseCase;
