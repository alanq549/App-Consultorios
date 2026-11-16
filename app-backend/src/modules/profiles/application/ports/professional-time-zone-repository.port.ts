/// ARCHIVO: src/modules/profiles/application/ports/professional-time-zone-repository.port.ts
/// Puerto focalizado del flujo dedicado de zona horaria (Fase 6, D0-9).
///
/// Se separa de `ProfessionalProfileRepository` (interfaz amplia) por segregación de interfaces:
/// el caso de uso solo necesita localizar el perfil, contar citas activas y fijar la zona.
///
/// Los métodos que participan de la unidad de trabajo exigen un `TransactionContext` activo: el
/// row lock de `ProfessionalProfile` (`FOR UPDATE`) se adquiere en el caso de uso y protege la
/// lectura de citas activas y la escritura de la zona contra concurrencia con reservas y CRUD de
/// agenda (D0-9). Degradar al cliente global anularía el bloqueo.

import { TransactionContext } from "@/shared/types/transaction-context";

export interface ProfessionalTimeZoneRepository {
  /// Lookup del id de perfil por `userId`. Lectura simple: admite ejecutarse fuera de transacción.
  findProfileIdByUserId(
    userId: number,
    txContext?: TransactionContext,
  ): Promise<number | null>;

  /// Cuenta las citas activas (`PENDING`/`CONFIRMED`) cuyo instante de fin (`endsAt`) es posterior
  /// a `at`. Para filas legacy sin `endsAt` replica el mapping aprobado de D0-1 (fecha civil en
  /// medianoche UTC + `endMin` local interpretados como UTC) **solo** si la fecha es canónica; las
  /// filas irresolubles se reportan por `countUnresolvedActiveAppointments`. Debe ejecutarse bajo
  /// el row lock.
  countActiveAppointmentsEndingAfter(
    profileId: number,
    at: Date,
    txContext: TransactionContext,
  ): Promise<number>;

  /// Cuenta las citas activas (`PENDING`/`CONFIRMED`) cuyos instantes no pueden datarse: sin
  /// `startsAt`/`endsAt` y con fecha civil no canónica, o con instantes mixtos. Coherente con
  /// `appointmentInstants`: son las filas que la migración de Fase 6 dejó pendientes de resolución
  /// manual. Debe ejecutarse bajo el row lock.
  countUnresolvedActiveAppointments(
    profileId: number,
    txContext: TransactionContext,
  ): Promise<number>;

  /// Fija la zona horaria IANA del perfil. Debe ejecutarse bajo el row lock (D0-9).
  setTimeZone(
    profileId: number,
    timeZone: string,
    txContext: TransactionContext,
  ): Promise<{ id: number; timeZone: string }>;
}
