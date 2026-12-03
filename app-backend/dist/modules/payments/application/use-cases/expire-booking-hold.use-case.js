"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ExpireBookingHoldUseCase = void 0;
const payment_errors_1 = require("../../domain/payment-errors");
/**
 * Caso de uso: Evaluación y expiración de un BookingHold.
 * Bajo el lock compartido de reserva, evalúa la ventana temporal:
 * - Si venció el TTL de 10 min y el pago está pendiente/incierto -> transiciona a EXPIRY_PENDING (+15 min).
 * - Si venció la ventana total de conciliación o el intento fue rechazado -> transiciona a EXPIRED y libera el slot una sola vez.
 */
class ExpireBookingHoldUseCase {
    constructor(slotLock, holdRepository, unitOfWork) {
        this.slotLock = slotLock;
        this.holdRepository = holdRepository;
        this.unitOfWork = unitOfWork;
    }
    async execute(input) {
        return this.unitOfWork.runInTransaction(async (tx) => {
            const hold = await this.holdRepository.findHoldById(input.holdId, tx);
            if (!hold) {
                throw new payment_errors_1.PaymentDomainError(`BookingHold con ID ${input.holdId} no fue encontrado.`);
            }
            // Adquiere lock pesimista compartido sobre el slot
            await this.slotLock.lockSlotForHold(hold.slot.professionalProfileId, hold.slot.serviceId, tx);
            // Comprobación de terminalidad idempotente
            if (hold.status === "EXPIRED") {
                return { success: true, status: "EXPIRED", released: false };
            }
            if (hold.status === "CONSUMED") {
                return { success: false, status: "CONSUMED", released: false };
            }
            const now = input.now ?? new Date();
            if (hold.status === "HELD") {
                // ¿Aún no vence el TTL de 10 minutos?
                if (now.getTime() < hold.heldExpiresAt.getTime()) {
                    return { success: false, status: "HELD", released: false };
                }
                // Si el intento fue rechazado o cancelado explícitamente, expira de inmediato
                if (input.providerStatus === "REJECTED" || input.providerStatus === "CANCELLED") {
                    const casSuccess = await this.holdRepository.updateHoldStatusWithCas({
                        holdId: hold.id,
                        expectedStatus: "HELD",
                        expectedVersion: hold.version,
                        newStatus: "EXPIRED",
                        releasedAt: now,
                        commandId: input.commandId,
                        reasonCode: input.reasonCode,
                    }, tx);
                    return { success: casSuccess, status: casSuccess ? "EXPIRED" : hold.status, released: casSuccess };
                }
                // Si venció el TTL pero aún está dentro de la ventana de conciliación (+15 min)
                if (now.getTime() <= hold.expiryPendingUntil.getTime()) {
                    const casSuccess = await this.holdRepository.updateHoldStatusWithCas({
                        holdId: hold.id,
                        expectedStatus: "HELD",
                        expectedVersion: hold.version,
                        newStatus: "EXPIRY_PENDING",
                        commandId: input.commandId,
                        reasonCode: input.reasonCode,
                    }, tx);
                    return {
                        success: casSuccess,
                        status: casSuccess ? "EXPIRY_PENDING" : hold.status,
                        released: false,
                    };
                }
                // Venció también la ventana de conciliación: expira definitivamente
                const casSuccess = await this.holdRepository.updateHoldStatusWithCas({
                    holdId: hold.id,
                    expectedStatus: "HELD",
                    expectedVersion: hold.version,
                    newStatus: "EXPIRED",
                    releasedAt: now,
                    commandId: input.commandId,
                    reasonCode: input.reasonCode,
                }, tx);
                return { success: casSuccess, status: casSuccess ? "EXPIRED" : hold.status, released: casSuccess };
            }
            if (hold.status === "EXPIRY_PENDING") {
                // ¿Aún estamos dentro de la ventana de gracia de 15 minutos?
                if (now.getTime() <= hold.expiryPendingUntil.getTime() &&
                    input.providerStatus !== "REJECTED" &&
                    input.providerStatus !== "CANCELLED") {
                    return { success: false, status: "EXPIRY_PENDING", released: false };
                }
                // Venció la ventana o el pago fue rechazado: liberar slot una sola vez
                const casSuccess = await this.holdRepository.updateHoldStatusWithCas({
                    holdId: hold.id,
                    expectedStatus: "EXPIRY_PENDING",
                    expectedVersion: hold.version,
                    newStatus: "EXPIRED",
                    releasedAt: now,
                    commandId: input.commandId,
                    reasonCode: input.reasonCode,
                }, tx);
                return { success: casSuccess, status: casSuccess ? "EXPIRED" : hold.status, released: casSuccess };
            }
            return { success: false, status: hold.status, released: false };
        });
    }
}
exports.ExpireBookingHoldUseCase = ExpireBookingHoldUseCase;
