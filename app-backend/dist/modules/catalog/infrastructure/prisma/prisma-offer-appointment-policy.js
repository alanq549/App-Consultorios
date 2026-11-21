"use strict";
/// ARCHIVO: src/modules/catalog/infrastructure/prisma/prisma-offer-appointment-policy.ts
/// Adaptador de lectura de citas para la política D5.
///
/// Es un sondeo temporal *read-only* sobre la tabla `Appointment` hasta que el módulo Appointments
/// exponga su contrato de lectura. No importa el módulo Appointments ni su infraestructura; sólo
/// reutiliza la aritmética UTC canónica compartida (`@/shared/time/appointment-datetime`).
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaOfferAppointmentPolicy = void 0;
const appointment_datetime_1 = require("@/shared/time/appointment-datetime");
const prisma_transaction_context_1 = require("./prisma-transaction-context");
class PrismaOfferAppointmentPolicy {
    async countByService(serviceId, txContext) {
        const db = (0, prisma_transaction_context_1.extractPrismaClient)(txContext);
        return db.appointment.count({ where: { serviceId } });
    }
    async hasBlockingAppointments(serviceId, now, txContext) {
        const db = (0, prisma_transaction_context_1.extractPrismaClient)(txContext);
        const appointments = await db.appointment.findMany({
            where: { serviceId, status: { in: ["PENDING", "CONFIRMED"] } },
            select: { date: true, startMin: true, endMin: true, startsAt: true, endsAt: true },
        });
        return appointments.some((appointment) => {
            const instants = (0, appointment_datetime_1.tryAppointmentInstants)(appointment);
            /// P2: una fila irresoluble no puede datarse; se considera bloqueante (fail-closed) para no
            /// desactivar una oferta que podría tener citas futuras sin resolver.
            if (!instants) {
                console.warn(`[Catalog] Se trató como bloqueante una cita del servicio ${serviceId} sin instantes autoritativos.`);
                return true;
            }
            return instants.endsAt.getTime() > now.getTime();
        });
    }
}
exports.PrismaOfferAppointmentPolicy = PrismaOfferAppointmentPolicy;
