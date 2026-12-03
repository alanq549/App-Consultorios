"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaBookingHoldAppointmentCreator = void 0;
const prisma_transaction_context_1 = require("../../../../src/shared/database/prisma-transaction-context");
const prisma_guest_retention_registrar_1 = require("./prisma-guest-retention-registrar");
const payment_errors_1 = require("../../domain/payment-errors");
/**
 * Crea la cita definitiva (`Appointment`) dentro de la misma transacción en que
 * se consume el `BookingHold` bajo el lock compartido, copiando los snapshots
 * comerciales, temporales y del profesional congelados en el hold y asociando
 * el `ClientProfile` o creando el `GuestClient` correspondiente.
 *
 * Para citas guest, registra la elegibilidad de retención/anonimización en
 * `GuestRetention` a través del puerto `GuestRetentionRegistrarPort`, en la
 * misma transacción.
 */
class PrismaBookingHoldAppointmentCreator {
    constructor(guestRetentionRegistrar) {
        this.guestRetentionRegistrar =
            guestRetentionRegistrar ?? new prisma_guest_retention_registrar_1.PrismaGuestRetentionRegistrar();
    }
    async createFromConsumedHold(hold, tx) {
        const db = (0, prisma_transaction_context_1.extractPrismaClientFromContext)(tx);
        // Idempotencia: si el PaymentIntent asociado al hold ya tiene appointmentId, devolverlo
        const existingIntent = await db.paymentIntent.findUnique({
            where: { bookingHoldId: hold.id },
            select: { id: true, appointmentId: true },
        });
        if (existingIntent?.appointmentId != null) {
            return { appointmentId: existingIntent.appointmentId };
        }
        let clientProfileId = null;
        let guestId = null;
        if (hold.clientUserId != null) {
            const clientProfile = await db.clientProfile.findUnique({
                where: { userId: hold.clientUserId },
                select: { id: true },
            });
            if (!clientProfile) {
                throw new payment_errors_1.PaymentDomainError(`No existe ClientProfile para el usuario ${hold.clientUserId} al consumir el hold ${hold.id}.`);
            }
            clientProfileId = clientProfile.id;
        }
        else {
            if (!hold.guestIdentity?.name || hold.guestIdentity.name.trim().length === 0) {
                throw new payment_errors_1.PaymentDomainError(`El hold guest ${hold.id} no tiene identidad guest (guestName) para crear la cita.`);
            }
            // D0-2: cada reserva guest genera su propia entidad GuestClient dentro de la misma tx
            const guest = await db.guestClient.create({
                data: {
                    name: hold.guestIdentity.name,
                    email: hold.guestIdentity.email ?? null,
                    phone: hold.guestIdentity.phone ?? null,
                },
                select: { id: true },
            });
            guestId = guest.id;
        }
        const created = await db.appointment.create({
            data: {
                clientProfileId,
                guestId,
                serviceId: hold.slot.serviceId,
                professionalProfileId: hold.slot.professionalProfileId,
                date: hold.slot.appointmentDate,
                startMin: hold.slot.startMin,
                endMin: hold.slot.endMin,
                timeZone: hold.slot.timeZone,
                startsAt: hold.slot.startsAt,
                endsAt: hold.slot.endsAt,
                status: "CONFIRMED",
                payment: "CONFIRMED",
                serviceNameSnapshot: hold.commercialSnapshot.serviceName,
                serviceDescriptionSnapshot: hold.commercialSnapshot.serviceDescription,
                servicePriceSnapshot: hold.commercialSnapshot.price,
                serviceCurrencySnapshot: hold.commercialSnapshot.currency,
                serviceDurationMinSnapshot: hold.commercialSnapshot.durationMin,
                professionalNameSnapshot: hold.commercialSnapshot.professionalName ?? null,
                professionalLastNameSnapshot: hold.commercialSnapshot.professionalLastName ?? null,
                tenantIdSnapshot: hold.tenantId,
                affiliationIdSnapshot: hold.affiliationId,
                snapshotStatus: "VERIFIED",
                creationSource: "APPLICATION",
            },
            select: { id: true },
        });
        // Registrar elegibilidad de retención para guest dentro de la misma transacción
        if (guestId != null && hold.slot.endsAt) {
            await this.guestRetentionRegistrar.registerEligibility(guestId, hold.slot.endsAt, tx);
        }
        if (existingIntent) {
            await db.paymentIntent.update({
                where: { id: existingIntent.id },
                data: { appointmentId: created.id },
            });
        }
        return { appointmentId: created.id };
    }
}
exports.PrismaBookingHoldAppointmentCreator = PrismaBookingHoldAppointmentCreator;
