/// ARCHIVO: src/shared/database/professional-profile-row-lock.ts
/// Bloqueo pesimista de la fila de un perfil profesional (`ProfessionalProfile`) con
/// `SELECT ... FOR UPDATE` (Fase 6, D0-9).
///
/// Es el punto de serialización compartido por las mutaciones de agenda y las reservas: el cambio
/// de zona horaria, el CRUD de horarios y the authenticated and guest booking use cases adquieren este
/// mismo lock como primera operación de su transacción, antes de leer estado (bloques, citas,
/// zona). Así una reserva concurrente no puede colarse entre la validación y la escritura, ni usar
/// una zona leída antes de que el profesional la cambie.
///
/// Debe invocarse SIEMPRE dentro de una transacción: fuera de ella el lock se libera al terminar la
/// sentencia y no protege nada, por eso la firma exige un `TransactionContext` y rechaza el
/// fallback silencioso al cliente Prisma global.

import { TransactionContext } from "@/shared/types/transaction-context";
import {
  extractPrismaClientFromContext,
  InvalidTransactionContextError,
} from "./prisma-transaction-context";

export async function lockProfessionalProfileForUpdate(
  profileId: number,
  txContext: TransactionContext | undefined,
): Promise<void> {
  if (!txContext) {
    throw new InvalidTransactionContextError(
      "[Database] lockProfessionalProfileForUpdate requiere un TransactionContext activo. " +
        "Se rechazó el fallback al cliente Prisma global para no ejecutar el lock fuera de la transacción prevista.",
    );
  }

  const db = extractPrismaClientFromContext(txContext);
  await db.$queryRaw`
    SELECT id FROM "ProfessionalProfile" WHERE id = ${profileId} FOR UPDATE
  `;
}
