/// ARCHIVO: src/modules/profiles/application/use-cases/set-professional-time-zone.use-case.ts
/// Caso de uso dedicado para fijar/cambiar la zona horaria del profesional (Fase 6, Misión 1 / D0-9).
///
/// Coordinación transaccional `lock → consulta de citas activas → update`:
/// 1. Valida que el identificador sea IANA real (sin asumir zona del host ni default).
/// 2. Localiza el perfil del titular y adquiere el row lock compartido de `ProfessionalProfile`
///    (`FOR UPDATE`) como primera operación de la transacción, antes de leer estado (D0-9).
/// 3. Cuenta las citas activas (`PENDING`/`CONFIRMED`) con `endsAt > now`: si existe alguna, aborta
///    SIN escribir, porque el cambio reinterpretaría reservas ya creadas (D0-8).
/// 4. Solo entonces actualiza la zona horaria.
///
/// El flujo es exclusivo del titular `PROFESSIONAL`; la autorización por rol se aplica en la ruta.

import { TransactionRunner } from "@/shared/types/transaction-context";
import { PrismaTransactionRunner } from "@/shared/database/prisma-transaction-context";
import { lockProfessionalProfileForUpdate } from "@/shared/database/professional-profile-row-lock";
import { isValidTimeZone } from "@/shared/time/zoned-datetime";
import { ProfessionalTimeZoneRepository } from "../ports/professional-time-zone-repository.port";
import { SetProfessionalTimeZoneInput } from "../dtos/professional-profile.dto";
import {
  ProfessionalProfileNotFoundError,
  ProfessionalTimeZoneLockedError,
  InvalidProfessionalTimeZoneError,
  UnresolvedActiveAppointmentsError,
} from "../../domain/profile-errors";

export class SetProfessionalTimeZoneUseCase {
  constructor(
    private readonly repo: ProfessionalTimeZoneRepository,
    private readonly runner: TransactionRunner = new PrismaTransactionRunner(),
  ) {}

  async execute(
    userId: number,
    input: SetProfessionalTimeZoneInput,
  ): Promise<{ timeZone: string }> {
    if (!isValidTimeZone(input.timeZone)) {
      throw new InvalidProfessionalTimeZoneError();
    }

    return this.runner.run(async (tx) => {
      const profileId = await this.repo.findProfileIdByUserId(userId, tx);
      if (profileId === null) {
        throw new ProfessionalProfileNotFoundError("Perfil profesional no existe");
      }

      // Lock al inicio de la transacción, antes de leer el estado que se va a validar.
      await lockProfessionalProfileForUpdate(profileId, tx);

      // Primero, las citas activas que no pueden datarse: el fallback UTC solo es válido sobre
      // filas canónicas, de modo que no se puede afirmar que sean pasadas (P2). Se bloquea el
      // cambio hasta su resolución manual.
      const unresolvedAppointments =
        await this.repo.countUnresolvedActiveAppointments(profileId, tx);
      if (unresolvedAppointments > 0) {
        throw new UnresolvedActiveAppointmentsError();
      }

      const activeAppointments =
        await this.repo.countActiveAppointmentsEndingAfter(profileId, new Date(), tx);
      if (activeAppointments > 0) {
        throw new ProfessionalTimeZoneLockedError();
      }

      const updated = await this.repo.setTimeZone(profileId, input.timeZone, tx);
      return { timeZone: updated.timeZone };
    });
  }
}
