/// ARCHIVO: src/modules/scheduling/application/ports/active-appointment-reader.port.ts
/// Puerto de consulta del impacto de la agenda sobre las citas (contexto Scheduling, Fase 6 Misión 3).
///
/// Scheduling consulta las citas a través de este contrato y **no** importa el repositorio Prisma de
/// Appointments: la frontera entre contextos se mantiene por puertos. La consulta es por profesional
/// (agenda global, D0-3), nunca por tenant.

import type { TransactionContext } from "@/shared/types/transaction-context";

/// Proyección mínima de una cita activa para evaluar cobertura.
export interface ActiveAppointmentView {
  id: number;
  date: Date;
  startMin: number;
  endMin: number;
  startsAt: Date | null;
  endsAt: Date | null;
  /// Zona snapshot de la reserva (D0-1); `null` en filas no reconciliadas.
  timeZone: string | null;
}

export interface ActiveAppointmentReader {
  /// Citas activas (`PENDING`/`CONFIRMED`) del profesional cuyo fin, resuelto sobre instantes reales,
  /// es posterior a `at`: instante autoritativo `endsAt > at`, o legacy canónica cuyo fin derivado
  /// (`date + endMin`) es futuro. Las filas no datables (instantes mixtos o fecha no canónica) también
  /// se devuelven para tratarlas de forma cerrada (fail-closed). Las citas ya terminadas —incluidas
  /// las legacy canónicas pasadas— se excluyen: no deben bloquear cambios de agenda (P2).
  listFutureActiveByProfile(
    profileId: number,
    at: Date,
    tx: TransactionContext,
  ): Promise<ActiveAppointmentView[]>;
}
