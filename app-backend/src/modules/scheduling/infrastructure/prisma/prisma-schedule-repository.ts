/// ARCHIVO: src/modules/scheduling/infrastructure/prisma/prisma-schedule-repository.ts
/// Implementación Prisma del puerto `ScheduleRepository` (contexto Scheduling, Fase 6 Misión 3).
///
/// Todas las operaciones usan el cliente del `TransactionContext` recibido: el CRUD de horarios se
/// ejecuta bajo el lock de perfil que abren los casos de uso. La tabla `Schedule` es tenant-neutral
/// (D0-3): nunca se filtra por `tenantId`.

import type { TransactionContext } from "@/shared/types/transaction-context";
import { extractPrismaClientFromContext } from "@/shared/database/prisma-transaction-context";
import type { WeeklyScheduleBlock } from "../../domain/schedule-block";
import type {
  CreateScheduleData,
  ScheduleRepository,
  UpdateScheduleData,
} from "../../application/ports/schedule-repository.port";

/// Cliente Prisma transaccional (o global) según el contexto recibido.
type Db = ReturnType<typeof extractPrismaClientFromContext>;

export class PrismaScheduleRepository implements ScheduleRepository {
  private db(tx: TransactionContext): Db {
    return extractPrismaClientFromContext(tx);
  }

  async listActiveByProfile(
    profileId: number,
    tx: TransactionContext,
  ): Promise<WeeklyScheduleBlock[]> {
    return this.db(tx).schedule.findMany({
      where: { profileId, isActive: true },
      orderBy: [{ dayOfWeek: "asc" }, { startMin: "asc" }],
    });
  }

  async findOwnedById(
    id: number,
    profileId: number,
    tx: TransactionContext,
  ): Promise<WeeklyScheduleBlock | null> {
    return this.db(tx).schedule.findFirst({ where: { id, profileId } });
  }

  async create(
    profileId: number,
    data: CreateScheduleData,
    tx: TransactionContext,
  ): Promise<WeeklyScheduleBlock> {
    return this.db(tx).schedule.create({
      data: {
        profileId,
        dayOfWeek: data.dayOfWeek,
        startMin: data.startMin,
        endMin: data.endMin,
      },
    });
  }

  async update(
    id: number,
    data: UpdateScheduleData,
    tx: TransactionContext,
  ): Promise<WeeklyScheduleBlock> {
    return this.db(tx).schedule.update({ where: { id }, data });
  }

  async deactivate(
    id: number,
    tx: TransactionContext,
  ): Promise<WeeklyScheduleBlock> {
    return this.db(tx).schedule.update({
      where: { id },
      data: { isActive: false },
    });
  }
}
