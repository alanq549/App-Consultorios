/// ARCHIVO: src/modules/scheduling/infrastructure/prisma/prisma-professional-profile-locator.ts
/// Implementación Prisma del puerto `ProfessionalProfileLocator` (contexto Scheduling, Misión 3).
///
/// Resuelve el perfil del titular autenticado por `userId`. Es una lectura simple que participa del
/// `TransactionContext` activo para que el lock posterior se tome sobre el mismo snapshot.

import type { TransactionContext } from "@/shared/types/transaction-context";
import { extractPrismaClientFromContext } from "@/shared/database/prisma-transaction-context";
import type { ProfessionalProfileLocator } from "../../application/ports/professional-profile-locator.port";

export class PrismaProfessionalProfileLocator
  implements ProfessionalProfileLocator
{
  async findProfileIdByUserId(
    userId: number,
    tx: TransactionContext,
  ): Promise<number | null> {
    const db = extractPrismaClientFromContext(tx);
    const profile = await db.professionalProfile.findUnique({
      where: { userId },
      select: { id: true },
    });

    return profile ? profile.id : null;
  }
}
