/// ARCHIVO: src/modules/scheduling/application/ports/professional-time-zone-reader.port.ts
/// Puerto de lectura de la zona horaria IANA del profesional (contexto Scheduling, Misión 4).
///
/// La disponibilidad se calcula en la zona del profesional (D0-1), nunca en la zona del proceso ni
/// del tenant: la agenda es global por perfil y el tenant no tiene zona. La persistencia de la zona
/// pertenece a Profiles; Scheduling la consume por este contrato para no acoplarse a su
/// infraestructura.

export interface ProfessionalTimeZoneReader {
  /// Zona IANA configurada del perfil, o `null` si aún no se ha configurado (D0-1). Un `null` no se
  /// interpreta como una zona: la disponibilidad falla explícitamente.
  findTimeZone(profileId: number): Promise<string | null>;
}
