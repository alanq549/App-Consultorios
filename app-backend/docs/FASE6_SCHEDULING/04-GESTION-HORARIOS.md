# Misión 3 — Gestión de horarios

## Estado

**`APROBADA / CLOSED` — 2026-11-15.** Núcleo de dominio, casos de uso, puertos, adaptadores Prisma y contrato HTTP del CRUD de horarios implementados, conectados y validados. La revisión independiente aprobó el cambio tras dos correcciones P2 en `PrismaActiveAppointmentReader` (citas legacy canónicas pasadas y filas irresolubles con instantes mixtos), sin bloqueadores adicionales. Evidencia al final del documento.

## Objetivo

Migrar Create/Update/Deactivate Schedule con validaciones de dominio, ownership y política explícita para citas existentes.

## Archivos a crear/tocar

- Crear casos de uso/repositorios en `src/modules/scheduling/`; adaptar `schedule.controller.ts`, `schedule.service.ts`, DTO y routes legacy.
- Aplicar el scope decidido en Misión 2 y el contrato temporal de Misión 1.
- Crear port de impacto/consulta de citas con Appointments; no importar su repositorio Prisma.
- `CreateSchedule`, `UpdateSchedule` y `DeactivateSchedule` abren transacción y adquieren `lockProfessionalProfileForUpdate(profileId, tx)` antes de leer horarios/citas o clasificar la mutación. Mantienen el lock hasta validar y escribir.
- En update/deactivate, `profileId` proviene del perfil autenticado; no buscar primero el `Schedule` por ID para descubrir su dueño. Tras tomar el lock, cargarlo con `where: { id, profileId }` y devolver no encontrado/no autorizado si no coincide.
- Añadir pruebas de rango, múltiplos de 15, solapamiento, permisos, concurrencia de edición y citas futuras.

## Reglas

- Actualización/desactivación se bloquea si deja cualquier cita futura/activa `PENDING` o `CONFIRMED` fuera de todos los bloques activos resultantes de su fecha/día en la zona snapshot de la cita; no reprogramar ni cancelar automáticamente.
- Cambios aditivos o cambios que sigan cubriendo íntegramente esas citas son permitidos. `CANCELLED` y `COMPLETED` no impiden el cambio.
- Consultar por fecha civil/instante según contrato aprobado, no `date >= new Date()` sobre medianoche UTC.
- Validar solapamientos concurrentes bajo el lock por perfil (serialización obligatoria) y conservar validación de dominio; una transacción sin ese lock no es garantía suficiente.
- Reservas normal y guest adquieren el mismo lock de perfil antes de leer la agenda y crear la cita; mantener orden de locks común.
- No borrar horarios referenciados ni modificar/cancelar citas de forma implícita.

## Aceptación

- Cambios incompatibles con reservas futuras aplican el resultado aprobado sin escritura parcial.
- Citas de hoy y cruces de zona/DST no se omiten en la detección.
- Es imposible insertar/update solapamientos bajo requests concurrentes.
- Tests DB real cubren dos creates y dos updates simultáneos al mismo perfil, con rangos que se solapan y cambios individualmente aditivos contra un estado previo.
- Pruebas DB real de reserva vs update/desactivación cubren ambos órdenes; incluir createGuest. Como máximo una operación incompatible confirma y todo estado final respeta cobertura.
- Errores de dominio se traducen explícitamente al contrato HTTP; compatibilidad verificada.

## Evidencia de implementación

**Implementación:** 2026-11-15. **Aprobada por revisión independiente el 2026-11-15** (tras correcciones P2; ver la nota «Corrección P2»).

### Contexto Scheduling (`src/modules/scheduling/`)

- `domain/schedule-block.ts` — modelo `WeeklyScheduleBlock` (profile-owned, tenant-neutral) y constantes ISO/D0-2 y de slot.
- `domain/schedule-policy.ts` — política pura compartida por Create/Update/Deactivate: `assertValidIsoWeekday`, `assertValidBlockRange`, `overlapsAnyBlock` (intervalos semiabiertos), `resolveCoverageInterval` (fail-closed ante instantes irresolubles) e `isAppointmentCovered` (cobertura sobre instantes reales en la zona snapshot, D0-8).
- `domain/scheduling-errors.ts` — errores de dominio `InvalidScheduleRangeError`, `ScheduleOverlapError`, `ScheduleNotFoundError`, `ScheduleCoverageError`, `ScheduleOwnerNotFoundError`.
- `application/ports/` — `ProfessionalProfileLocator`, `ScheduleRepository` (transaccional, exige `TransactionContext`) y `ActiveAppointmentReader`; la frontera con Appointments se mantiene por puertos.
- `application/use-cases/create-schedule.use-case.ts` / `update-schedule.use-case.ts` / `deactivate-schedule.use-case.ts` — coordinación transaccional `resolver perfil → lockProfessionalProfileForUpdate → leer → validar → escribir` (D0-9). El `profileId` se deriva del usuario autenticado; el bloque se carga con `where: { id, profileId }` (404 uniforme si es ajeno).
- `application/schedule-coverage.ts` — `assertAppointmentsRemainCovered`: ninguna cita activa futura (`PENDING`/`CONFIRMED`) puede quedar fuera de la agenda resultante; falla cerrado si no puede datarse.
- `infrastructure/prisma/` — adaptadores `PrismaScheduleRepository`, `PrismaActiveAppointmentReader` (filtra por `professionalProfileId` y `status IN [PENDING, CONFIRMED]`, sin particionar por tenant), `PrismaProfessionalProfileLocator`, `PrismaScheduleReader`.
- **Corrección P2 (revisión independiente, 2026-11-15)** — `PrismaActiveAppointmentReader` excluía filas irresolubles antes de poder datarlas. Ahora el filtro grueso trae toda fila con **cualquiera** de los dos instantes ausente (`endsAt IS NULL OR startsAt IS NULL`) más las futuras autoritativas (`endsAt > at`), y la decisión final se toma con `tryAppointmentInstants`: se conserva si está **completamente datada y futura**, o si es **irresoluble** (instantes mixtos, incluido `startsAt IS NULL` con `endsAt` pasado, o fecha no canónica sin instantes) para fallar de forma cerrada (fail-closed). Las **legacy canónicas ya pasadas** (`date + endMin ≤ at`) se descartan y no bloquean cambios de agenda. Criterio alineado con `PrismaProfessionalProfileRepository`.
- `http/schedule-error-mapper.ts` — `mapScheduleErrorToHttp`: 404 uniforme (no encontrado / sin perfil), 409 (solape / cobertura), 400 (rango inválido).
- `index.ts` — frontera pública: expone modelo, puertos, política, errores y casos de uso; **no** exporta adaptadores Prisma.

### Capa de compatibilidad (`src/modules/schedule/`)

- `schedule.service.ts` — ensambla los casos de uso con los adaptadores Prisma y conserva la firma histórica (`create`, `update`, `remove`, `findByProfessional`).
- `schedule.controller.ts` — **defecto corregido**: el controlador resolvía el perfil con Prisma y pasaba `professionalProfile.id` como `userId`, rompiendo la derivación `userId → profileId` de los casos de uso (provocaba 500). Ahora pasa `req.user!.id` y traduce los errores con `mapScheduleErrorToHttp`, garantizando los códigos 400/404/409 del contrato.

### Pruebas

- `tests/scheduling/schedule-policy.unit.test.ts` — 18 pruebas de la política pura: día ISO 1–7, rango (múltiplos de 15, `0 ≤ startMin < endMin ≤ 1440`), solapamiento semiabierto (adyacentes no solapan), `resolveCoverageInterval` (instantes persistidos, mapping legacy canónico, instantes mixtos/no canónicos → `null`) e `isAppointmentCovered` incluyendo DST en `America/New_York`.
- `tests/scheduling/schedule-management.http.test.ts` — 20 pruebas HTTP con DB real: creación del titular; 400 (día ISO inválido, fin ≤ inicio, no múltiplo de 15); 409 (solape); adyacentes permitidos; update propio; 409 update solapado; 404 update/delete ajeno e inexistente; update aditivo que mantiene la cita cubierta; 409 de update/delete que dejaría una cita futura fuera (sin escritura parcial ni cancelación implícita); delete propio; delete permitido con citas canceladas; **regresión P2** (3): una cita legacy canónica pasada no impide desactivar el horario, una cita irresoluble por fecha no canónica sigue bloqueando, y una cita irresoluble con instantes mixtos (`startsAt` ausente, `endsAt` pasado) sigue bloqueando (fail-closed).
- `tests/scheduling/schedule-concurrency.integration.test.ts` (DB real) — 7 pruebas con el lock real del motor verificado vía `pg_blocking_pids`:
  1. dos `CreateSchedule` concurrentes con rangos solapados (inicios distintos) → exactamente uno confirma, el perdedor es `ScheduleOverlapError` y solo persiste un bloque activo;
  2. dos `UpdateSchedule` concurrentes, individualmente aditivos contra el estado previo → exactamente uno confirma, sin solapamiento final;
  3. reserva normal vs. `UpdateSchedule` y vs. `DeactivateSchedule` concurrentes → como máximo una operación incompatible confirma y el estado final respeta la cobertura;
  4. reserva normal vs. actualización en **ambos órdenes** deterministas (mutación primero → reserva fuera de horario; reserva primero → cobertura) y reserva **guest** vs. actualización/desactivación en ambos órdenes;
  5. una cita `CANCELLED` no bloquea la desactivación (se evalúa por instantes reales y estado).

### Comandos y resultados

- `npx tsc --noEmit` → exit 0.
- `npx vitest run` → **656/656** pruebas en **79 archivos** (Misión 2 cerró en 611; +45 pruebas de esta misión: 18 unit + 20 HTTP + 7 concurrencia).
