import { TransactionContext } from "@/shared/types/transaction-context";

export interface ClientProfileLookupPort {
  /**
   * Resuelve el ID de perfil de cliente a partir del ID de usuario autenticado.
   * Retorna `null` si el usuario no tiene perfil de cliente.
   */
  findProfileIdByUserId(userId: number, tx?: TransactionContext): Promise<number | null>;
}

