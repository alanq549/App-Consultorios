"use strict";
/// ARCHIVO: src/modules/appointments/appointment-lifecycle.ts
/// Orquestador global del ciclo de vida de las citas.
///
/// Propósito: extraer la lógica del cron a una función testeable. Es un job de sistema de alcance
/// global: NO filtra por tenant ni asume un tenant por defecto. `Appointment` no pertenece a un
/// tenant (el alcance se deriva de la afiliación del profesional), de modo que el job procesa por
/// igual las citas de todos los tenants.
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.processAppointmentLifecycle = processAppointmentLifecycle;
const prisma_1 = __importDefault(require("../../src/shared/database/prisma"));
const appointment_datetime_1 = require("@/shared/time/appointment-datetime");
const appointment_lifecycle_policy_1 = require("./domain/appointment-lifecycle-policy");
const prisma_appointment_outbox_1 = require("./infrastructure/prisma/prisma-appointment-outbox");
const prisma_transaction_context_1 = require("../../src/shared/database/prisma-transaction-context");
const appointmentOutbox = new prisma_appointment_outbox_1.PrismaAppointmentOutbox();
/// Procesa el ciclo de vida de las citas pendientes y confirmadas:
/// - `PENDING` cuya hora de inicio ya pasó y nunca se confirmó → `CANCELLED`.
/// - `CONFIRMED` cuya hora de fin ya pasó → `COMPLETED`.
///
/// Transición idempotente: cada cambio usa `updateMany` con el `id` **y el estado esperado** como
/// filtro, y la notificación se envía sólo si `count === 1`. Así, si dos instancias del backend
/// (varias réplicas) ejecutan el cron a la vez, únicamente una gana la transición y notifica; la
/// otra obtiene `count === 0` y no vuelve a notificar. No se requiere Redis ni lock distribuido.
///
/// Limitación conocida: si el proceso cae **después** de confirmar el cambio de estado y **antes**
/// de enviar la notificación, ésta puede perderse. La idempotencia protege contra el doble envío,
/// no contra la pérdida; para entrega garantizada haría falta un outbox transaccional (un lock
/// distribuido por sí solo no cierra esa ventana).
///
/// @param now Instante de referencia (inyectable en pruebas; por defecto el actual).
/// @returns Número de citas cuyo estado cambió.
async function processAppointmentLifecycle(now = new Date()) {
    const nowMs = now.getTime();
    let changes = 0;
    const appointments = await prisma_1.default.appointment.findMany({
        where: {
            status: { in: ["PENDING", "CONFIRMED"] },
        },
        include: {
            clientProfile: true,
            professional: true,
        },
    });
    for (const appointment of appointments) {
        // Fase 6: se prefieren los instantes autoritativos (`startsAt`/`endsAt`); para filas legacy
        // canónicas sin ellos se cae al mapping aprobado de D0-1. Nunca se reinterpreta con la zona del
        // proceso.
        const instants = (0, appointment_datetime_1.tryAppointmentInstants)(appointment);
        /// P2: una fila sin instantes autoritativos y no canónica no puede datarse. Se omite (y se
        /// registra) en lugar de reinterpretarla como si ya estuviera reconciliada.
        if (!instants) {
            console.warn(`[Appointments] El ciclo de vida omitió la cita ${appointment.id}: no tiene instantes autoritativos.`);
            continue;
        }
        const start = instants.startsAt.getTime();
        const end = instants.endsAt.getTime();
        // 🔴 cancelar si nunca se confirmó
        if (appointment.status === "PENDING" && start <= nowMs) {
            (0, appointment_lifecycle_policy_1.assertAppointmentLifecycleTransition)({
                from: "PENDING",
                to: "CANCELLED",
                actor: "SYSTEM",
                now,
                startsAt: instants.startsAt,
                endsAt: instants.endsAt,
            });
            const count = await prisma_1.default.$transaction(async (tx) => {
                const changed = await tx.appointment.updateMany({
                    where: { id: appointment.id, status: "PENDING", lifecycleVersion: appointment.lifecycleVersion },
                    data: { status: "CANCELLED", lifecycleVersion: { increment: 1 } },
                });
                if (changed.count !== 1)
                    return 0;
                const updated = await tx.appointment.findUniqueOrThrow({ where: { id: appointment.id }, select: { lifecycleVersion: true } });
                await appointmentOutbox.enqueue({
                    aggregateId: appointment.id,
                    aggregateVersion: updated.lifecycleVersion,
                    eventOrdinal: 0,
                    eventType: "APPOINTMENT_STATUS_CHANGED",
                    payload: { appointmentId: appointment.id, clientUserId: appointment.clientProfile?.userId ?? null, professionalUserId: appointment.professional.userId, fromStatus: "PENDING", toStatus: "CANCELLED", cancelledBy: "SYSTEM", actor: { type: "SYSTEM" } },
                }, (0, prisma_transaction_context_1.createPrismaTransactionContext)(tx));
                return 1;
            });
            changes += count;
            continue;
        }
        // 🟢 completar si terminó
        if (appointment.status === "CONFIRMED" && end <= nowMs) {
            (0, appointment_lifecycle_policy_1.assertAppointmentLifecycleTransition)({
                from: "CONFIRMED",
                to: "COMPLETED",
                actor: "SYSTEM",
                now,
                startsAt: instants.startsAt,
                endsAt: instants.endsAt,
            });
            const count = await prisma_1.default.$transaction(async (tx) => {
                const changed = await tx.appointment.updateMany({
                    where: { id: appointment.id, status: "CONFIRMED", lifecycleVersion: appointment.lifecycleVersion },
                    data: { status: "COMPLETED", lifecycleVersion: { increment: 1 } },
                });
                if (changed.count !== 1)
                    return 0;
                const updated = await tx.appointment.findUniqueOrThrow({ where: { id: appointment.id }, select: { lifecycleVersion: true } });
                await appointmentOutbox.enqueue({
                    aggregateId: appointment.id,
                    aggregateVersion: updated.lifecycleVersion,
                    eventOrdinal: 0,
                    eventType: "APPOINTMENT_STATUS_CHANGED",
                    payload: { appointmentId: appointment.id, clientUserId: appointment.clientProfile?.userId ?? null, professionalUserId: appointment.professional.userId, fromStatus: "CONFIRMED", toStatus: "COMPLETED", actor: { type: "SYSTEM" } },
                }, (0, prisma_transaction_context_1.createPrismaTransactionContext)(tx));
                return 1;
            });
            changes += count;
        }
    }
    return changes;
}
