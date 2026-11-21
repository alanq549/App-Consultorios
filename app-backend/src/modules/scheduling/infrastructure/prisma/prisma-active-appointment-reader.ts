/// ARCHIVO: src/modules/scheduling/infrastructure/prisma/prisma-active-appointment-reader.ts
/// Implementación Prisma del puerto `ActiveAppointmentReader` (contexto Scheduling, Fase 6 Misión 3).
///
/// Consulta las citas activas del profesional **por `professionalProfileId`** (agenda global, D0-3),
/// sin particionar por tenant. Solo lee: no muta citas.
///
/// Una fila con **cualquiera** de los dos instantes ausente es heterogénea (P2) y se decide con
/// `tryAppointmentInstants`:
/// - **Completamente datada** (`startsAt` y `endsAt` presentes): futura autoritativa si `endsAt > at`.
/// - Legacy **canónica** (fecha a medianoche UTC, ambos instantes ausentes): puede datarse con el
///   mapping de D0-1, por lo que solo se devuelve si su fin derivado (`date + endMin`) es futuro.
/// - **Irresoluble** (instantes mixtos o fecha no canónica): no puede datarse y se conserva para que
///   la cobertura la trate de forma cerrada (fail-closed).

import type { PrismaClient } from "@prisma/client";
import prismaClient from "@/shared/database/prisma";
import type { TransactionContext } from "@/shared/types/transaction-context";
import { extractPrismaClientFromContext } from "@/shared/database/prisma-transaction-context";
import { tryAppointmentInstants } from "@/shared/time/appointment-datetime";
import type {
  ActiveAppointmentReader,
  ActiveAppointmentView,
} from "../../application/ports/active-appointment-reader.port";

/// Cliente Prisma transaccional (o global) según el contexto recibido.
type Db = ReturnType<typeof extractPrismaClientFromContext>;

export class PrismaActiveAppointmentReader implements ActiveAppointmentReader {
  constructor(
    private readonly prisma: Pick<PrismaClient, "appointment"> = prismaClient,
  ) {}

  async listFutureActiveByProfile(
    profileId: number,
    at: Date,
    tx: TransactionContext,
  ): Promise<ActiveAppointmentView[]> {
    const db: Db = extractPrismaClientFromContext(tx);

    /// Filtro grueso en SQL: fin autoritativo futuro, o **cualquiera** de los dos instantes ausente
    /// (a refinar). No se puede discriminar en SQL entre legacy canónica y fila irresoluble, así que
    /// ambas se traen para decidir con `tryAppointmentInstants` (mitad del contrato fail-closed).
    const candidates = await db.appointment.findMany({
      where: {
        professionalProfileId: profileId,
        status: { in: ["PENDING", "CONFIRMED"] },
        OR: [{ endsAt: { gt: at } }, { endsAt: null }, { startsAt: null }],
      },
      select: {
        id: true,
        date: true,
        startMin: true,
        endMin: true,
        startsAt: true,
        endsAt: true,
        timeZone: true,
      },
    });

    /// Fila completamente datada: el filtro SQL ya garantizó `endsAt > at` (futura autoritativa).
    /// Fila incompleta: legacy canónica solo si su fin derivado (`date + endMin`) es futuro; las
    /// irresolubles (instantes mixtos o fecha no canónica) se conservan para fallar cerrado (P2).
    return candidates.filter((row) => {
      if (row.startsAt != null && row.endsAt != null) return true;

      const instants = tryAppointmentInstants(row);
      if (!instants) return true;

      return instants.endsAt > at;
    });
  }

  /// Proyección de ocupación para disponibilidad (Misión 4): todas las citas no canceladas cuya
  /// fecha civil cae en `[from, to]`. La ventana la aporta el llamador (±1 día) para capturar citas
  /// que cruzan medianoche y solapan por instantes reales (P1). Las filas no datables se devuelven
  /// para que el cálculo falle de forma cerrada (P2).
  async listOccupiedByProfileWindow(
    profileId: number,
    from: Date,
    to: Date,
    tx?: TransactionContext,
  ): Promise<ActiveAppointmentView[]> {
    const db = tx ? extractPrismaClientFromContext(tx) : this.prisma;
    return db.appointment.findMany({
      where: {
        professionalProfileId: profileId,
        date: { gte: from, lte: to },
        status: { not: "CANCELLED" },
      },
      select: {
        id: true,
        date: true,
        startMin: true,
        endMin: true,
        startsAt: true,
        endsAt: true,
        timeZone: true,
      },
    });
  }
}
