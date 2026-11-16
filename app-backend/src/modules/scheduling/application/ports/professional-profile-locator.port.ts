/// ARCHIVO: src/modules/scheduling/application/ports/professional-profile-locator.port.ts
/// Puerto para resolver el perfil profesional del titular autenticado (contexto Scheduling).
///
/// El CRUD de horarios trabaja sobre la agenda del profesional **autenticado**: el `profileId` se
/// deriva del `userId` de la sesión y nunca del `Schedule` objetivo (no se descubre al dueño por el
/// ID del bloque). Así, un horario ajeno resulta indistinguible de uno inexistente.

import type { TransactionContext } from "@/shared/types/transaction-context";

export interface ProfessionalProfileLocator {
  /// `id` del perfil profesional asociado al usuario, o `null` si el usuario no tiene perfil.
  findProfileIdByUserId(
    userId: number,
    tx: TransactionContext,
  ): Promise<number | null>;
}
