# Misión 5 — Garantía contra reservas solapadas

## Estado

**`APROBADA / CLOSED` — 2026-11-15.** La garantía transaccional de no solapamiento vive en la base de datos mediante una constraint PostgreSQL `EXCLUDE USING gist` sobre `(professionalProfileId WITH =, tstzrange(startsAt, endsAt, '[)') WITH &&)`, parcial para `status <> 'CANCELLED'` y con instantes autoritativos presentes. La validación de dominio se conserva como respuesta clara, pero la constraint es la autoridad final: cubre cualquier ruta de escritura, no depende del `serviceId` ni del tenant, y traduce la violación (`SQLSTATE 23P01`) a HTTP 409. Aprobada por revisión independiente sin hallazgos bloqueantes. Evidencia al final del documento.

## Objetivo

Establecer una única garantía transaccional que impida que reservas concurrentes acepten intervalos solapados para el mismo profesional.

## Archivos a crear/tocar

- Revisar `appointments.service.ts`, `prisma/schema.prisma` y helper de lock de Service.
- Implementar constraint PostgreSQL `EXCLUDE USING gist` según D0-5 sobre profesional y `tstzrange(startsAt,endsAt,'[)')`, parcial donde `status <> 'CANCELLED'`; habilitar `btree_gist` en migración controlada.
- Retirar la unicidad legacy por mismo inicio en `(professionalProfileId,date,startMin)`; de lo contrario una cita cancelada seguiría bloqueando ese inicio aunque la constraint parcial la excluya.
- Antes de aplicar, reportar intervalos existentes que colisionan y exigir resolución explícita; no borrar/cancelar datos automáticamente.
- Mantener validación de dominio para respuesta clara, pero tratar la constraint como autoridad final; traducir SQLSTATE de exclusión a HTTP 409.
- Añadir pruebas de integración concurrentes con base real para servicios distintos, inicio distinto, mismo inicio, reservas normales y guest.

## Límites

- El lock de una fila `Service` serializa cambios/reservas de esa oferta, pero no arbitra por sí mismo conflictos de otros servicios del profesional.
- No afirmar garantía por un `findFirst` seguido de `create` sin una exclusión/lock común en la misma transacción.
- La regla de intervalos es semiabierta `[start,end)`; adyacentes válidos. Las citas canceladas no ocupan; cualquier otro estado sí, conforme al baseline.
- Mantener orden estable de locks y timeout/retry explícitos para evitar deadlocks o éxito falso.

## Aceptación

- Requests concurrentes para intervalos solapados, incluso entre clínicas/servicios distintos: exactamente una reserva confirma; la otra recibe conflicto.
- Intervalos no solapados y slots adyacentes válidos según política.
- Pruebas repiten suficiente concurrencia y comprueban persistencia, no solo el código HTTP.
- La garantía persiste ante cualquier ruta de escritura y no depende del mismo `serviceId`.

## Evidencia de implementación

**Implementación:** 2026-11-15. **Pendiente de revisión independiente.**

### Migración (núcleo de la garantía, D0-5)

- `prisma/migrations/20261115130000_appointment_overlap_exclusion/migration.sql`:
  1. Habilita `btree_gist` (el operador `=` de la columna escalar dentro del índice GiST lo requiere; `&&` sobre `tstzrange` ya viene del núcleo).
  2. Bloque `DO` que **reporta y aborta** si existen rangos inválidos (`startsAt >= endsAt`) o pares de citas activas solapadas del mismo profesional. No borra ni cancela datos: exige resolución manual previa.
  3. Retira la unicidad legacy `Appointment_professionalProfileId_date_startMin_key`. Sin este retiro, una cita `CANCELLED` seguiría bloqueando su inicio aunque la constraint parcial la excluya (no se podría reutilizar ese inicio).
  4. Añade `Appointment_instants_order_check` (`CHECK` nullable-safe: `startsAt < endsAt` solo cuando ambos existen).
  5. Añade la constraint `Appointment_no_overlap_per_professional` (`EXCLUDE USING gist`), parcial para `status <> 'CANCELLED'` **y con `startsAt`/`endsAt` no nulos**.
- Retiro de unicidad en `prisma/schema.prisma`: se eliminó `@@unique([professionalProfileId, date, startMin])` del modelo `Appointment`; la garantía se documenta como constraint SQL cruda (Prisma no expresa `EXCLUDE` en el schema). Se conservan los índices `[professionalProfileId, date]`, `[clientProfileId, status]` y `[serviceId]`.

### Corrección P2 durante la validación (guardián NULL)

La primera versión de la constraint usaba el predicado `WHERE (status <> 'CANCELLED')` sin más. La suite completa reveló que `tstzrange(NULL, NULL, '[)')` es el rango **ilimitado** `(,)`, de modo que cualquier cita sin instantes (filas legacy/irresolubles que el proyecto **persiste a propósito** y arbitra *fail-closed* en la capa de aplicación) colisionaba con **todas** las citas del profesional. El predicado se corrigió a `status <> 'CANCELLED' AND startsAt IS NOT NULL AND endsAt IS NOT NULL`: la constraint arbitra únicamente reservas con **instantes autoritativos resueltos**, preservando el diseño *fail-closed* documentado en Misiones 1/3. La constraint aplicada en la BD de test fue verificada por `pg_get_constraintdef` (coincide con el predicado corregido).

### Traducción de error

- `src/modules/appointments/appointment-overlap-error.ts` — `isAppointmentOverlapViolation(error)`: detecta la violación de exclusión inspeccionando `meta.code === '23P01'` (`exclusion_violation`), el nombre de la constraint (`Appointment_no_overlap_per_professional`) y el SQLSTATE embebido en `message`/`meta.message`/`meta.database_error`, ya que Prisma la reporta como `P2004`/`P2010` sin código dedicado.
- `src/modules/appointments/appointments.service.ts` — ambas creaciones (`create` y `createGuest`) se envuelven en `persistAppointment`, que convierte la violación de exclusión en `AppError("Horario ocupado", 409)`. La validación de dominio `validateOverlap` (instantes reales, ventana ±1 día, *fail-closed*) se conserva como respuesta clara previa; la constraint es la autoridad final ante carreras.

### Pruebas

- `tests/appointments/appointment-overlap-error.unit.test.ts` — 5 pruebas unitarias de `isAppointmentOverlapViolation`: `P2004` con `meta.code=23P01`; nombre de constraint en `meta.database_error`; `P2010` con `23P01` embebido; `P2002` no se confunde; errores genéricos/no-objeto → `false`.
- `tests/scheduling/appointment-overlap-constraint.integration.test.ts` — 6 pruebas de integración contra PostgreSQL real (Misión 5):
  1. rechaza el solapamiento entre **ofertas distintas** del mismo profesional y permite intervalos adyacentes `[start, end)`;
  2. la unicidad legacy por mismo inicio fue retirada: una cita `CANCELLED` no ocupa su inicio, pero la activa sigue siendo autoridad (tercer solape activo → rechazado);
  3. reservas concurrentes registradas en ofertas distintas → exactamente una confirma, la otra `AppError` 409;
  4. inserciones directas concurrentes (sin lock de aplicación) → exactamente una persiste: la garantía es de la base y no depende del servicio;
  5. reservas guest concurrentes en ofertas distintas → exactamente una confirma;
  6. contrato HTTP concurrente (`POST /api/appointments/create-guest`) → `[201, 409]`, nunca 500.
  - Los conteos se acotan por `professionalProfileId` **y fecha** (el perfil se comparte entre casos; sin el filtro por fecha los conteos se contaminarían).

### Comandos y resultados

- `npx tsc --noEmit` → exit 0.
- `npx vitest run` → **688/688** pruebas en **84 archivos** (base previa: 677/677 en 82; +11 pruebas de esta misión: 5 unit + 6 integración).
- Verificación directa en base de test: `pg_get_constraintdef` confirma `Appointment_no_overlap_per_professional` con el predicado `status <> 'CANCELLED' AND startsAt IS NOT NULL AND endsAt IS NOT NULL`; `Appointment_instants_order_check` presente; índice legacy ausente; migración registrada en `_prisma_migrations`.
