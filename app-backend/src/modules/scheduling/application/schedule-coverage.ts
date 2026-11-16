/// ARCHIVO: src/modules/scheduling/application/schedule-coverage.ts
/// Guarda de cobertura compartida por Update/Deactivate (Fase 6, Misión 3 — D0-6/D0-8).
///
/// Antes de confirmar un cambio de agenda se verifican las citas activas (`PENDING`/`CONFIRMED`) del
/// profesional que aún no terminan: adquirirlas se delega en `ActiveAppointmentReader` (Scheduling no
/// importa el repositorio Prisma de Appointments). Cada cita debe quedar **íntegramente** cubierta por
/// la agenda resultante, evaluada en la zona snapshot de la cita. Una cita cuyos instantes no pueden
/// datarse se trata de forma cerrada (fail-closed): bloquea el cambio en lugar de asumirla cubierta.

import type { TransactionContext } from "@/shared/types/transaction-context";
import type { ActiveAppointmentReader } from "./ports/active-appointment-reader.port";
import {
  isAppointmentCovered,
  resolveCoverageInterval,
  type BlockWindow,
} from "../domain/schedule-policy";
import { ScheduleCoverageError } from "../domain/scheduling-errors";

/// Verifica que todas las citas activas futuras sigan cubiertas por `blocks`.
///
/// @throws ScheduleCoverageError si alguna cita quedaría fuera o no puede datarse.
export async function assertAppointmentsRemainCovered(
  profileId: number,
  blocks: readonly BlockWindow[],
  appointments: ActiveAppointmentReader,
  at: Date,
  tx: TransactionContext,
): Promise<void> {
  const active = await appointments.listFutureActiveByProfile(profileId, at, tx);

  for (const appointment of active) {
    const interval = resolveCoverageInterval(appointment);

    /// Fail-closed: una cita irresoluble no puede afirmarse cubierta; se bloquea el cambio.
    if (!interval) {
      throw new ScheduleCoverageError(
        "No se puede verificar la cobertura de una cita activa cuyos instantes no son datables.",
      );
    }

    if (!isAppointmentCovered(interval, blocks)) {
      throw new ScheduleCoverageError();
    }
  }
}
