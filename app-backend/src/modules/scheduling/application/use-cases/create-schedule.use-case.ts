/// ARCHIVO: src/modules/scheduling/application/use-cases/create-schedule.use-case.ts
/// Caso de uso: crear un bloque de agenda del profesional titular (Fase 6, Misión 3).
///
/// Coordinación transaccional `lock → leer → validar → escribir` (D0-9):
/// 1. Valida el rango antes de abrir la transacción (fail-fast; no gasta conexión en payloads inválidos).
/// 2. Dentro de la transacción, resuelve el perfil del titular (no el de un `Schedule`) y adquiere el
///    row lock compartido de `ProfessionalProfile` (`FOR UPDATE`) como primera operación.
/// 3. Con el lock tomado, lee los bloques activos y rechaza cualquier solapamiento.
/// 4. Crea el bloque bajo el mismo lock, de modo que dos altas concurrentes del mismo perfil no
///    puedan insertar solapamientos.

import { TransactionRunner } from "@/shared/types/transaction-context";
import { PrismaTransactionRunner } from "@/shared/database/prisma-transaction-context";
import { lockProfessionalProfileForUpdate } from "@/shared/database/professional-profile-row-lock";
import type { WeeklyScheduleBlock } from "../../domain/schedule-block";
import {
  assertValidBlockRange,
  assertValidIsoWeekday,
  overlapsAnyBlock,
} from "../../domain/schedule-policy";
import { ScheduleOverlapError, ScheduleOwnerNotFoundError } from "../../domain/scheduling-errors";
import type { ProfessionalProfileLocator } from "../ports/professional-profile-locator.port";
import type {
  CreateScheduleData,
  ScheduleRepository,
} from "../ports/schedule-repository.port";

export interface CreateScheduleInput {
  /// Usuario autenticado (titular). El perfil se deriva de él, nunca del `Schedule`.
  userId: number;
  data: CreateScheduleData;
}

export class CreateScheduleUseCase {
  constructor(
    private readonly profiles: ProfessionalProfileLocator,
    private readonly schedules: ScheduleRepository,
    private readonly runner: TransactionRunner = new PrismaTransactionRunner(),
  ) {}

  async execute(input: CreateScheduleInput): Promise<WeeklyScheduleBlock> {
    const { userId, data } = input;

    /// Validación pura previa (D0-2/D0-7).
    assertValidIsoWeekday(data.dayOfWeek);
    assertValidBlockRange(data.startMin, data.endMin);

    return this.runner.run(async (tx) => {
      const profileId = await this.profiles.findProfileIdByUserId(userId, tx);
      if (profileId === null) {
        throw new ScheduleOwnerNotFoundError();
      }

      // Lock del perfil ANTES de leer los bloques: serializa con reservas y demás mutaciones (D0-9).
      await lockProfessionalProfileForUpdate(profileId, tx);

      const active = await this.schedules.listActiveByProfile(profileId, tx);
      if (
        overlapsAnyBlock(active, data.dayOfWeek, data.startMin, data.endMin)
      ) {
        throw new ScheduleOverlapError();
      }

      return this.schedules.create(profileId, data, tx);
    });
  }
}
