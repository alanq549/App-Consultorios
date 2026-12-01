import type { TransactionContext } from "@/shared/types/transaction-context";

/**
 * Puerto que permite a Payments registrar la elegibilidad de un GuestClient
 * para el proceso de retención/anonimización, sin cruzar una dependencia directa
 * hacia el módulo de Appointments.
 *
 * La implementación concreta (`PrismaGuestRetentionRegistrar`) vive en la capa
 * de infraestructura de Payments y es inyectada desde el wiring.
 */
export interface GuestRetentionRegistrarPort {
  /**
   * Registra (o actualiza) la elegibilidad de anonimización del guest.
   * Debe ejecutarse dentro de la misma transacción en que se crea la cita.
   *
   * @param guestId   ID del `GuestClient` recién creado.
   * @param endsAt    Instante de fin de la cita (base para calcular eligibleAt).
   * @param tx        Contexto de transacción activo.
   */
  registerEligibility(guestId: number, endsAt: Date, tx: TransactionContext): Promise<void>;
}
