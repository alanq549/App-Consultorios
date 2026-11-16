/// ARCHIVO: src/modules/scheduling/application/use-cases/deactivate-schedule.use-case.ts
/// Caso de uso: desactivar (soft delete) un bloque de agenda del profesional titular (Fase 6, Misión 3).
///
/// Coordinación transaccional `lock → leer → validar → escribir` (D0-9):
/// 1. En la transacción, resuelve el perfil del titular y adquiere el row lock compartido de
///    `ProfessionalProfile` (`FOR UPDATE`) como primera operación.
/// 2. Con el lock tomado, carga el bloque con `where: { id, profileId }` (404 uniforme si no es suyo).
/// 3. Verifica que **ninguna** cita activa futura quede fuera de la agenda resultante (D0-6).
/// 4. Marca el bloque como inactivo bajo el mismo lock (nunca lo elimina físicamente ni cancela citas).

import { TransactionRunner } from "@/shared/types/transaction-context";
import { PrismaTransactionRunner } from "@/shared/database/prisma-transaction-context";
import { lockProfessionalProfileForUpdate } from "@/shared/database/professional-profile-row-lock";
import type { WeeklyScheduleBlock } from "../../domain/schedule-block";
import type { BlockWindow } from "../../domain/schedule-policy";
import {
  ScheduleNotFoundError,
  ScheduleOwnerNotFoundError,
} from "../../domain/scheduling-errors";
import { assertAppointmentsRemainCovered } from "../schedule-coverage";
import type { ActiveAppointmentReader } from "../ports/active-appointment-reader.port";
import type { ProfessionalProfileLocator } from "../ports/professional-profile-locator.port";
import type { ScheduleRepository } from "../ports/schedule-repository.port";

export interface DeactivateScheduleInput {
  /// Usuario autenticado (titular).
  userId: number;
  scheduleId: number;
}

export class DeactivateScheduleUseCase {
  constructor(
    private readonly profiles: ProfessionalProfileLocator,
    private readonly schedules: ScheduleRepository,
    private readonly appointments: ActiveAppointmentReader,
    private readonly runner: TransactionRunner = new PrismaTransactionRunner(),
  ) {}

  async execute(input: DeactivateScheduleInput): Promise<WeeklyScheduleBlock> {
    const { userId, scheduleId } = input;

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

      const active = await this.schedules.listActiveByProfile(profileId, tx);
      const resulting: BlockWindow[] = active
        .filter((block) => block.id !== scheduleId)
        .map((block) => ({
          dayOfWeek: block.dayOfWeek,
          startMin: block.startMin,
          endMin: block.endMin,
        }));

      await assertAppointmentsRemainCovered(
        profileId,
        resulting,
        this.appointments,
        new Date(),
        tx,
      );

      return this.schedules.deactivate(scheduleId, tx);
    });
  }
}
