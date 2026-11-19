# Misión 2 — Snapshots históricos

## Estado de implementación

**`IMPLEMENTED / PENDING CODE REVIEW` (2026-11-19).** Se agregaron snapshots comerciales/contextuales `VERIFIED` en reservas autenticadas y guest usando `CatalogReader` dentro de la transacción; legacy permanece `LEGACY_UNVERIFIED` y su valor de servicio se marca `CURRENT_REFERENCE`; solo seed nuevo recibe `DEMO_SEED`; la identidad del fixture incluye fecha civil; una cita reutilizada conserva snapshots y origen; y la base rechaza snapshots verificados incompletos. El dry-run de [appointment-snapshot-preflight.sql](../../prisma/diagnostics/appointment-snapshot-preflight.sql) reporta conteos/nulidad sin sintetizar historia. La revisión P1 de la suite PostgreSQL seed se corrigió: ahora el guard exige el nombre `APP_DATABASE_HOST_FOR_TEST_GUARD`, host de test fijado y distinto al de aplicación, y nombre de base identificable como test antes de cualquier consulta o escritura. Se añadieron unit tests para host de aplicación, nombre genérico y metadatos ausentes. La integración real seed requiere una `TEST_DATABASE_URL_PSG` con nombre de base de test y `TEST_DATABASE_HOST` fijado; con la configuración local actual, esa suite no debe escribir y queda pendiente de ejecutar. No cerrar la misión ni iniciar la siguiente hasta recibir el nuevo veredicto del code reviewer. No se expone `creationSource` en DTO público.

## Objetivo

Evitar que una cita cambie de significado cuando se editen ofertas, perfiles o afiliaciones.

## Archivos a crear/tocar

- `prisma/schema.prisma`, migración y mapper de Appointment para snapshots comerciales/contextuales, `snapshotStatus` y `creationSource` (`APPLICATION`, `DEMO_SEED`, `LEGACY_UNKNOWN`).
- Value object de snapshot en `appointments/domain/` y contrato `BookableService` si falta un dato aprobado.
- `appointments.dto.ts` y mapper de salida; revisar consumers frontend y `src/seed/client.seed.ts`.

## Reglas

- Capturar datos comerciales dentro de la transacción de reserva, desde el `CatalogReader` tenant-aware: servicio, precio exacto, moneda y duración.
- Persistir y responder precio como decimal string con dos posiciones; nunca convertir a `number`.
- Mantener `startsAt`, `endsAt`, `timeZone`, fecha civil y minutos de Fase 6 como datos autoritativos.
- `snapshotStatus=VERIFIED` solo para nuevas citas; filas antiguas conservan snapshots nulos y `LEGACY_UNVERIFIED`.
- Migrar con columnas snapshot nullable; backfill de filas anteriores a `LEGACY_UNVERIFIED` y `creationSource=LEGACY_UNKNOWN`. Crear snapshots solo en la transacción de reserva; si falta un dato requerido, abortar la creación en vez de escribir un snapshot parcial o marcado `VERIFIED`.
- Para registros nuevos del seed, capturar snapshots desde Catalog y marcar explícitamente origen demo; `VERIFIED` describe integridad de snapshots, no historicidad/autenticidad de la cita. Aplicar `creationSource` y tratamiento de filas reutilizadas según D0-3/D0-5 aprobados en [01-DECISIONES.md](01-DECISIONES.md).
- Si el seed encuentra y reutiliza una cita preexistente, no marcarla como demo ni elevarla a `VERIFIED` sin evidencia persistida de su origen y de la captura de snapshots. Conservar su `snapshotStatus` y snapshots comerciales existentes; si carece de ellos, no sintetizarlos desde el Catalog actual. La reparación temporal legacy que el seed ya realiza no constituye evidencia comercial ni autoriza cambiar el estado histórico. La clasificación pendiente se resuelve por la migración aprobada, no por el seed.
- `creationSource` se establece una sola vez: reserva normal `APPLICATION`, fila nueva del seed `DEMO_SEED`, fila preexistente sin evidencia `LEGACY_UNKNOWN`. No exponer este metadato interno en DTOs públicos.
- No copiar PII del cliente/guest; perfil y afiliación históricos se limitan a nombre profesional y los IDs de tenant/afiliación.
- No cambiar la regla Catalog D5 sobre modificación de ofertas sin aprobación explícita.

## Datos legacy y aceptación

- No afirmar que el valor actual de Service representa el valor histórico real. API marca legado; recibo/cobro histórico se oculta hasta reconciliación manual.
- Dry-run reporta conteos y nulidad; no rellena snapshots históricos desde valores mutables.
- Tests prueban inmutabilidad tras editar/desactivar Service/Profile, precisión de precio, error ante snapshot incompleto, creación idempotente del seed (nuevo vs. reutilizado) y que ninguna fila preexistente se promueva a demo/`VERIFIED` sin evidencia.
