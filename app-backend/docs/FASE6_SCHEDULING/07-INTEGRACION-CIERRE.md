# Misión 6 — Integrar, retirar legacy y cerrar Fase 6

## Estado

**`APROBADA / CLOSED` — 2026-11-15.** La revisión independiente aprobó la Misión 6 y con ella cerró la Fase 6; registró un **P3** documental (el resumen de Fase 6 aún marcaba la Misión 4 como pendiente de revisión) que quedó alineado en [REFACTOR_PHASES.md](../REFACTOR_PHASES.md), junto con los demás estados residuales detectados en el barrido (`00-PLAN.md` seguía como «planificada, no aprobada» y `06-CONCURRENCIA.md` como pendiente de revisión). El contexto Scheduling expone su propia capa HTTP y su composition root (`scheduling.wiring.ts`), `app.wiring.ts` lo ensambla y `app.ts` monta el router canónico en `/api/schedules` con el mismo contrato. El módulo legacy `src/modules/schedule/` fue retirado por completo (5 archivos) tras migrar sus consumidores. Se corrigió además un defecto de integración de la capa HTTP: `express-async-errors` debe evaluarse **antes** que los módulos de rutas para que el `throw` de los controladores async alcance el `errorHandler`. Evidencia al final del documento.

## Objetivo

Consolidar scheduling, la lectura de disponibilidad y el punto transaccional de reserva sin duplicar reglas.

## Archivos a revisar/tocar

- Registrar el contexto objetivo en `src/app.ts`/composition root; retirar handlers duplicados de `src/modules/schedule/` tras migrar consumidores.
- Revisar `src/modules/appointments/`, `src/modules/catalog/`, workers, seeds y cualquier uso de fecha/minutos/`dayOfWeek`.
- Actualizar `prisma/schema.prisma`, migraciones y documentación solo con decisiones aprobadas.
- Actualizar `docs/REFACTOR_PHASES.md`, baseline y contratos frontend si cambia API.

## Validación requerida

- Tests de zona IANA, titularidad/autorización, perfil sin zona, domingo, transición DST, mapeo de datos, ownership y política de cambios.
- Integración HTTP/DB para disponibilidad y carreras con distintos servicios/inicios; suite enfocada y completa.
- Prueba concurrente en DB real de `SetProfessionalTimeZone` vs create normal/guest, cubriendo ambas órdenes de lock y ausencia de cita con zona obsoleta.
- Pruebas concurrentes en DB real de `UpdateSchedule`/`DeactivateSchedule` vs reserva normal y guest; cubrir ambas órdenes y demostrar que nunca se confirma una cita fuera del horario final.
- Pruebas concurrentes en DB real para `CreateSchedule`/`UpdateSchedule`/`DeactivateSchedule` entre sí, incluyendo cambios aparentemente aditivos; demostrar serialización antes de lectura y ausencia de bloques solapados o citas sin cobertura.
- `npx tsc --noEmit`, `npm run build`, validación de migraciones y revisión de datos reconciliados.
- Buscar conversiones locales `new Date("...T00:00:00")`, mapeos `0/7` inconsistentes y consultas de citas por fecha sin convención temporal.

## Cierre

- Decisiones de Misión 0 están aprobadas; no quedan defaults temporales o tenant implícitos.
- Reserva usa una única garantía persistente; la disponibilidad no se presenta como bloqueo.
- Cambios de horario respetan las citas existentes bajo política aprobada.
- Reviewer independiente aprueba sin hallazgos bloqueantes; riesgos pendientes pasan explícitamente a Fase 7.

## Evidencia de implementación

**Implementación:** 2026-11-15. **Pendiente de revisión independiente.**

### Integración y retirada del legacy

- `src/modules/scheduling/http/schedule.controller.ts` — controlador canónico del contexto con inyección de dependencias (el legacy usaba métodos estáticos sobre un servicio). Deriva el perfil del `req.user!.id` y traduce los errores con `mapScheduleErrorToHttp` (400/404/409).
- `src/modules/scheduling/http/schedule.routes.ts` — `createScheduleRouter(controller)` reproduciendo el contrato previo: `GET /professional/:profileId` (público con `resolvePublicTenantMiddleware()`), `POST /`, `PUT /:id`, `DELETE /:id` (`authMiddleware` + `requireRole("PROFESSIONAL")`).
- `src/modules/scheduling/application/dto/schedule.dto.ts` — DTO de entrada movido al contexto (día ISO con normalización `0→7`, múltiplos de 15, `0 ≤ startMin < endMin ≤ 1440`), reutilizando las constantes del dominio.
- `src/modules/scheduling/scheduling.wiring.ts` — composition root del contexto (mismo patrón que `catalog.wiring.ts`): ensambla los adaptadores Prisma con los casos de uso, la proyección pública de la agenda y `GetAvailabilityUseCase`, y construye controlador y router. Las dependencias inter-módulo (`ActiveAffiliationChecker`, `CatalogReader`) se reciben por parámetro; los adaptadores Prisma dejan de exportarse por la frontera.
- `src/modules/scheduling/index.ts` — frontera pública actualizada: se añaden el DTO, el controlador, el router y el mapeador de errores; se mantiene la no exportación de adaptadores de infraestructura.
- `src/app.wiring.ts` — sección 4: `schedulingContainer = createSchedulingCompositionRoot({ affiliationChecker, catalogReader })`; `scheduleRouter` se exporta para `app.ts`. `AppointmentService.injectDependencies` recibe `schedulingContainer.getAvailability` (antes se construía aquí). Se eliminan los imports directos de adaptadores del contexto.
- `src/app.ts` — se retira `import schedulesRoutes from "./modules/schedule/schedule.routes"`; `/api/schedules` pasa a montar `scheduleRouter` desde `@/app.wiring`.
- **Retirados:** `src/modules/schedule/schedule.controller.ts`, `schedule.dto.ts`, `schedule.routes.ts`, `schedule.service.ts`, `schedule.types.ts`.

### Defecto corregido: orden de `express-async-errors`

- `express-async-errors` parchea `Layer.prototype.handle` mediante un *setter*, así que sólo envuelve las capas creadas **después** de su importación; las capas ya construidas conservan el handler sin envolver y un `throw` dentro de un controlador `async` queda como *unhandled rejection* (la petición no responde). El módulo legacy no lo evidenciaba porque propagaba con `next(err)`.
- Se movió `import "express-async-errors";` al **primer** import de `src/app.ts`, antes de cualquier módulo de rutas, con un comentario que documenta el motivo. Efecto: el `throw` de los controladores async (Scheduling y los demás contextos que lo usan) llega al `errorHandler`.

### Barrido de convenciones temporales

- Sin conversiones `new Date("...T00:00:00")` locales pendientes: la codificación de fecha civil sigue siendo medianoche UTC (`civilDateToUtcMidnight`, `buildUTCDate`) y el único uso de `T00:00:00Z` está en los flujos de fecha canónica ya revisados.
- Sin mapeos `0/7` inconsistentes: la normalización está centralizada en `zoned-datetime.ts:toIsoWeekday` y en el DTO de Scheduling; la agenda y la disponibilidad consumen el día ISO 1–7.
- Los consumidores de horarios (`Appointments`, seeds, workers) no leen `Schedule` por fuera de los puertos de Scheduling.

### Pruebas

- `tests/scheduling/schedule-management.http.test.ts` — 20 pruebas HTTP con DB real; se mantienen íntegras contra la capa HTTP canónica (400 de día ISO/rango, 409 de solape y cobertura, 404 uniforme de ownership, regresiones P2 de citas legacy/irresolubles).
- `tests/scheduling/schedule-concurrency.integration.test.ts` (DB real) — **8** pruebas con el lock real verificado vía `pg_blocking_pids`; ya no depende de `ScheduleService` (ensambla los casos de uso con los adaptadores Prisma como el composition root). Nueva prueba: **`CreateSchedule` vs. `DeactivateSchedule` concurrentes** (bloque previo 540–660, alta 600–720) → la desactivación confirma y el estado final no deja bloques activos solapados.
- `tests/scheduling/appointment-reservation-concurrency.integration.test.ts` (DB real) — **3** pruebas; nueva prueba: **reserva guest vs. cambio de zona horaria en ambos órdenes** — (1) cambio a `America/New_York` y luego reserva guest → la cita queda con la zona nueva; (2) reserva guest y luego cambio → el cambio se rechaza con `ProfessionalTimeZoneLockedError` y la zona permanece `UTC`. Nunca se persiste una cita con zona obsoleta.
- `tests/scheduling/zoned-datetime.unit.test.ts` — import del DTO redirigido a la frontera del contexto (`@/modules/scheduling`).

### Comandos y resultados

- `npx tsc --noEmit` → exit 0.
- `npx vitest run` → **694/694** pruebas en **84 archivos** PASS (692 al cierre de la Misión 4; +2 aportadas por esta misión).
- `npm run build` (`tsc -p tsconfig.build.json && tsc-alias`) → exit 0.
- `npx vitest run tests/scheduling/schedule-management.http.test.ts` → 20/20 PASS (la regresión se reprodujo primero de forma aislada: 13 *timeouts* + 13 *unhandled rejections* antes de mover el import de `express-async-errors`).

### Riesgos trasladados a Fase 7

- Snapshots de servicio/precio/duración/profesional/clínica y política de cancelación/pago corresponden a Fase 7; la agenda de Fase 6 sólo garantiza instantes y zona.
- Los bloqueos/consultas de horario asumen agenda global del perfil (D0-3); un horario físico distinto por clínica requeriría una decisión nueva y cambio de modelo.

