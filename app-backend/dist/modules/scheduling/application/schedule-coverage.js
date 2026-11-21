"use strict";
/// ARCHIVO: src/modules/scheduling/application/schedule-coverage.ts
/// Guarda de cobertura compartida por Update/Deactivate (Fase 6, Misión 3 — D0-6/D0-8).
///
/// Antes de confirmar un cambio de agenda se verifican las citas activas (`PENDING`/`CONFIRMED`) del
/// profesional que aún no terminan: adquirirlas se delega en `ActiveAppointmentReader` (Scheduling no
/// importa el repositorio Prisma de Appointments). Cada cita debe quedar **íntegramente** cubierta por
/// la agenda resultante, evaluada en la zona snapshot de la cita. Una cita cuyos instantes no pueden
/// datarse se trata de forma cerrada (fail-closed): bloquea el cambio en lugar de asumirla cubierta.
Object.defineProperty(exports, "__esModule", { value: true });
exports.assertAppointmentsRemainCovered = assertAppointmentsRemainCovered;
const schedule_policy_1 = require("../domain/schedule-policy");
const scheduling_errors_1 = require("../domain/scheduling-errors");
/// Verifica que todas las citas activas futuras sigan cubiertas por `blocks`.
///
/// @throws ScheduleCoverageError si alguna cita quedaría fuera o no puede datarse.
async function assertAppointmentsRemainCovered(profileId, blocks, appointments, at, tx) {
    const active = await appointments.listFutureActiveByProfile(profileId, at, tx);
    for (const appointment of active) {
        const interval = (0, schedule_policy_1.resolveCoverageInterval)(appointment);
        /// Fail-closed: una cita irresoluble no puede afirmarse cubierta; se bloquea el cambio.
        if (!interval) {
            throw new scheduling_errors_1.ScheduleCoverageError("No se puede verificar la cobertura de una cita activa cuyos instantes no son datables.");
        }
        if (!(0, schedule_policy_1.isAppointmentCovered)(interval, blocks)) {
            throw new scheduling_errors_1.ScheduleCoverageError();
        }
    }
}
