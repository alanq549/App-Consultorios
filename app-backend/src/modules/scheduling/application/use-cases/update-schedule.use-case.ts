/// ARCHIVO: src/modules/scheduling/application/use-cases/update-schedule.use-case.ts
/// Caso de uso: actualizar un bloque de agenda del profesional titular (Fase 6, Misión 3).
///
/// Coordinación transaccional `lock → leer → validar → escribir` (D0-9):
/// 1. En la transacción, resuelve el perfil del titular y adquiere el row lock compartido de
///    `ProfessionalProfile` (`FOR UPDATE`) como primera operación (no se descubre al dueño por el ID).
/// 2. Con el lock tomado, carga el bloque con `where: { id, profileId }`; si no coincide con el
///    titular, se trata como inexistente (404 uniforme).
/// 3. Valida el rango resultante y rechaza solapamientos con los demás bloques activos.
/// 4. Verifica que **ninguna** cita activa futura quede fuera de la agenda resultante (D0-6).
/// 5. Persiste el cambio bajo el mismo lock.

import { TransactionRunner } from "@/shared/types/transaction-context";
import { PrismaTransactionRunner } from "@/shared/database/prisma-transaction-context";
import { lockProfessionalProfileForUpdate } from "@/shared/database/professional-profile-row-lock";
import type { WeeklyScheduleBlock } from "../../domain/schedule-block";
import {
  assertValidBlockRange,
  overlapsAnyBlock,
  type BlockWindow,
} from "../../domain/schedule-policy";
import {
  ScheduleNotFoundError,
  ScheduleOverlapError,
  ScheduleOwnerNotFoundError,
} from "../../domain/scheduling-errors";
import { assertAppointmentsRemainCovered } from "../schedule-coverage";
import type { ActiveAppointmentReader } from "../ports/active-appointment-reader.port";
import type { ProfessionalProfileLocator } from "../ports/professional-profile-locator.port";
import type {
  ScheduleRepository,
  UpdateScheduleData,
} from "../ports/schedule-repository.port";

export interface UpdateScheduleInput {
  /// Usuario autenticado (titular).
  userId: number;
  scheduleId: number;
  data: UpdateScheduleData;
}

export class UpdateScheduleUseCase {
  constructor(
    private readonly profiles: ProfessionalProfileLocator,
    private readonly schedules: ScheduleRepository,
    private readonly appointments: ActiveAppointmentReader,
    private readonly runner: TransactionRunner = new PrismaTransactionRunner(),
  ) {}

  async execute(input: UpdateScheduleInput): Promise<WeeklyScheduleBlock> {
    const { userId, scheduleId, data } = input;

    return this.runner.run(async (tx) => {
      const profileId = await this.profiles.findProfileIdByUserId(userId, tx);
      if (profileId === null) {
        throw new ScheduleOwnerNotFoundError();
      }

      // Lock del perfil ANTES de leer el bloque y las citas (D0-9).
      await lockProfessionalProfileForUpdate(profileId, tx);

      const schedule = await this.schedules.findOwnedById(scheduleId, profileId, tx);
      if (!schedule) {
        throw new ScheduleNotFoundError();
      }

      const newStart = data.startMin ?? schedule.startMin;
      const newEnd = data.endMin ?? schedule.endMin;
      const isActive = data.isActive ?? schedule.isActive;

      assertValidBlockRange(newStart, newEnd);

      const active = await this.schedules.listActiveByProfile(profileId, tx);
      const others: BlockWindow[] = active
        .filter((block) => block.id !== scheduleId)
        .map((block) => ({
          dayOfWeek: block.dayOfWeek,
          startMin: block.startMin,
          endMin: block.endMin,
        }));

      if (
        isActive &&
        overlapsAnyBlock(others, schedule.dayOfWeek, newStart, newEnd)
      ) {
        throw new ScheduleOverlapError();
      }

      /// Agenda resultante: los demás bloques activos y, si sigue activo, este bloque con su nuevo
      /// rango. Sobre ella se evalúa la cobertura de las citas activas futuras.
      const resulting: BlockWindow[] = isActive
        ? [
            ...others,
            { dayOfWeek: schedule.dayOfWeek, startMin: newStart, endMin: newEnd },
          ]
        : others;

      await assertAppointmentsRemainCovered(
        profileId,
        resulting,
        this.appointments,
        new Date(),
        tx,
      );

      return this.schedules.update(scheduleId, data, tx);
    });
  }
}
