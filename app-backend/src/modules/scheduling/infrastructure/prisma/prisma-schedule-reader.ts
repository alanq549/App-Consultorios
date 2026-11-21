/// ARCHIVO: src/modules/scheduling/infrastructure/prisma/prisma-schedule-reader.ts
/// Implementación Prisma del puerto `ScheduleReader`.
///
/// La lectura filtra por `profileId` (agenda global por perfil) y por `isActive`; no conoce
/// `tenantId` porque la tabla `Schedule` es tenant-neutral (D0-3). La visibilidad por tenant se
/// resuelve en el caso de uso, no aquí.

import type { PrismaClient } from "@prisma/client";
import prismaClient from "@/shared/database/prisma";
import type { WeeklyScheduleBlock } from "../../domain/schedule-block";
import type { ScheduleReader } from "../../application/ports/schedule-reader.port";
import type { TransactionContext } from "@/shared/types/transaction-context";
import { extractPrismaClientFromContext } from "@/shared/database/prisma-transaction-context";

export class PrismaScheduleReader implements ScheduleReader {
  constructor(
    private readonly prisma: Pick<PrismaClient, "schedule"> = prismaClient,
  ) {}

  async listActiveBlocks(profileId: number, tx?: TransactionContext): Promise<WeeklyScheduleBlock[]> {
    const db = tx ? extractPrismaClientFromContext(tx) : this.prisma;
    return db.schedule.findMany({
      where: { profileId, isActive: true },
      orderBy: { dayOfWeek: "asc" },
    });
  }
}
