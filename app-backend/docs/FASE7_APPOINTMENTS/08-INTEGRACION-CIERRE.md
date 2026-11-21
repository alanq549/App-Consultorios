# Misión 7 — Integración y cierre

## Estado

**`CLOSED / CODE REVIEW APPROVED` (2026-11-21).** Veredicto independiente del code reviewer recibido y aprobado sin hallazgos bloqueantes. El monolito `appointments.service.ts` queda completamente retirado, reemplazado por casos de uso, adaptadores y puertos. Reviews consume `AppointmentReviewEligibilityPort` con proyección pública segura (`select` estricto sin campos privados de cita). Misión 7 y Fase 7 están concluidas y cerradas.

## Avance y auditoría inicial

- Se movió `AuthenticatedBookingPort` a `application/ports/` y se añadió `tests/architecture/appointments-dependencies.unit.test.ts`. La prueba comprueba que dominio/aplicación no importen Prisma, `shared/database` o infraestructura y que los puertos no se declaren fuera de `application/ports/`.
- Se retiró `appointments.service.ts`. La creación autenticada y guest usa `PrismaAppointmentBookingAdapter`; lifecycle, pago/auditoría y lecturas se ensamblan con casos de uso y adaptadores desde `appointments.wiring.ts`. El worker de lifecycle ejecuta el procesador Prisma de infraestructura y no contiene escrituras directas.
- `tests/appointments/appointments-composition-root.unit.test.ts` verifica que actor, locks Perfil→Oferta, booking y outbox compartan el contexto de transacción y que el outbox se encole antes del commit.
- Hallazgo de revisión actualizado: el adaptador ya no ofrece `create()` ni `createGuest()`. La persistencia guest se denomina `createGuestInTransaction()` y exige `TransactionContext`; las integraciones Catalog/Scheduling que validan reservas completas pasan por ambos casos de uso. El helper de DB tests usa rate limit de prueba permitido y llaves guest únicas; las fixtures limpian citas, outbox e idempotencia de su tenant.
- El controller dejó de construir `PrismaGuestRetentionRepository` y `PlatformRetentionAuthorization` como fallback. Si legal hold/release o retry no fueron inyectados por el composition root, la petición reporta error explícito. `appointments-controller-composition-root.unit.test.ts` cubre las tres dependencias ausentes.
- Auditoría de referencias: no quedan usos de `AppointmentService` ni `appointments.service` en `src/` o `tests/`. Los accesos runtime a `prisma.appointment` dentro del contexto están confinados a `appointments/infrastructure/prisma/`; el seed demo mantiene su escritura explícita como consumidor de bootstrap. Catalog y Scheduling acceden mediante sus propios adaptadores. Reviews consume `AppointmentReviewEligibilityPort` inyectado desde el composition root para elegibilidad de creación y scope de participante, sin consultar `prisma.appointment`. El resto de coincidencias son fixtures y aserciones de pruebas.
- Validación tras los cambios del reviewer (2026-11-20): grupo focalizado de reservas/controller pasó 6/6 archivos y 23/23 pruebas, incluida concurrencia PostgreSQL. La primera suite completa encontró una carrera temporal en una fixture de retención de Profiles, que ahora fija `releasedAt` en `GREATEST(clock_timestamp(), createdAt)`; su integración pasó 10/10. La suite completa posterior pasó 114/114 archivos y 824/824 pruebas con PostgreSQL/Redis habilitados. `npx tsc --noEmit --pretty false`, `npm run build` y `git diff --check` pasaron. Vitest mantiene el aviso de Vite `configLoader` y emite logs esperados de pruebas que simulan fallos.
- La revisión posterior detectó el acoplamiento de Reviews a Appointment. Se añadió `AppointmentReviewEligibilityPort`, implementado en `appointments/infrastructure/prisma/` e inyectado desde `app.wiring.ts`:
  * Reviews ya no accede directamente a `prisma.appointment` ni hace scopes de participante con joins de Appointment en consultas batch.
  * La proyección pública `getProfessionalReviews(professionalProfileId)` se movió al contrato `AppointmentReviewEligibilityPort.findProfessionalReviews()`, eliminando las consultas relacionales directas `appointment: { professionalProfileId }` y el `include: { appointment: { clientProfile } }` de `reviews.service.ts`.
  * Corrección P1 de privacidad: la consulta en `PrismaAppointmentReviewEligibility.findProfessionalReviews` sustituyó el `include: { appointment }` por un `select` estricto a nivel de reseña y cita (`appointment: { select: { clientProfile: { select: { name, lastName, avatar } } } }`), impidiendo la exposición de `notes`, montos, fechas, estados o cualquier campo escalar privado de la cita. `tests/reviews/reviews-tenancy.http.test.ts` siembra notas clínicas privadas y añade aserciones explícitas verificando que `notes` y demás campos internos de la cita no se serialicen en el endpoint público.
  * La prueba arquitectónica `tests/architecture/appointments-dependencies.unit.test.ts` se fortaleció para comprobar tanto la ausencia de `prisma.appointment` como la de relaciones relacionales `appointment:` dentro de `src/modules/reviews/`.
  * La integración HTTP de Reviews (`tests/reviews/reviews-tenancy.http.test.ts`) se ejecutó y validó exitosamente contra la base de datos (16/16 pruebas pasando).
  * La decisión baseline se actualizó en `BASELINE_DECISIONS.md`: los contratos de elegibilidad y proyección de citas quedan resueltos en Fase 7 mediante adaptadores de Appointments; el trabajo de persistencia/titularidad de proyecciones y recálculo de rating pertenece a Reviews (owner), Fase 9.
- La verificación de migración forzó `DATABASE_URL_psg=TEST_DATABASE_URL_PSG`: `prisma migrate status` indicó schema al día y `prisma migrate diff` resultó vacío. No se aplicó ninguna migración durante esa verificación. Se evitó usar el datasource de aplicación por defecto.
- `prisma migrate status` consultado inicialmente sin ese override apuntó al datasource normal y reportó pendiente únicamente la nueva migración de alineación de defaults/índices. No se aplicó allí; queda para el despliegue autorizado del entorno de desarrollo después de revisar el diff/plan de migración.
- La auditoría final de `src/` y `tests/` no encuentra `AppointmentService` ni imports/rutas de `appointments.service`. Los accesos Prisma runtime de Appointment están en adaptadores `infrastructure/prisma/` y en el seed demo aprobado; Reviews delega completamente su validación de estado, participante y proyección pública en el puerto aprobado sin acoplarse a la persistencia de Appointment. La prueba de arquitectura protege dependencias de dominio/aplicación y fronteras de Reviews.
- Veredicto de cierre de Misión 7 (2026-11-21): APPROVED por el revisor independiente. Selección explícita en el adaptador de infraestructura aprobada; no se exponen notas ni campos privados en la proyección pública; integración HTTP (16/16), pruebas arquitectónicas (3/3), build y typecheck reportados y verificados. Misión 7 y Fase 7 quedan oficialmente cerradas.

## Objetivo

Retirar el monolito de Appointments cuando todos sus consumidores usen los casos de uso y puertos aprobados.

## Archivos a revisar/tocar

- `src/modules/appointments/`, `src/app.ts`, `src/app.wiring.ts`, workers y seeds.
- Migraciones/schema, pruebas de Appointments/Scheduling/Catalog y contratos frontend.
- `docs/REFACTOR_PHASES.md`, `docs/BASELINE_DECISIONS.md` y estados de misión.

## Validación requerida

- Pruebas de dominio, casos de uso, adaptadores con DB real, HTTP y concurrencia; revisar dry-run de migración.
- `npx tsc --noEmit`, `npx vitest run` y `npm run build`.
- Buscar acceso Prisma a Appointment fuera del adaptador/casos legacy declarados y llamadas directas a NotificationService.
- Dependency test verifica que domain/application no importen Prisma ni `shared/database`; todos los ports viven en `application/ports/` y los adaptadores concretos en `infrastructure/`. Test del composition root verifica mismo TransactionContext y orden Perfil→Oferta.
- Verificar seeds idempotentes, FKs, XOR, snapshots legacy y constraint de exclusión de Fase 6.
- Pruebas DB de idempotencia guest concurrente/rollback y job de anonimización con retención/legal hold.

## Secuencia de despliegue y reversa

1. Verificar evidencia de aprobación D0-1–D0-12 y preflight de filas legacy; generar reporte y respaldo antes de cualquier migración. Si faltan mappings XOR, detener el despliegue.
2. Aplicar primero migraciones expand-only compatibles con el código vigente; completar los backfills aprobados y validar restricciones/snapshots. No borrar columnas ni rutas antiguas en este paso.
3. Desplegar adapters/casos de uso con rutas existentes conservadas. Para lifecycle, evitar doble procesamiento: detener el worker legacy antes de habilitar el nuevo y comprobar una sola instancia lógica activa.
4. Habilitar comandos/workers por etapas, monitorear locks, errores, outbox, DLQ, anonimización y divergencia de lecturas. Cambiar consumidores a `/v2` solo después de comprobar compatibilidad de datos y scopes.
5. Retirar caminos legacy únicamente tras demostrar que no hay llamadas ni filas que dependan de ellos; el cierre de migración registra conteos finales y evidencia.

Reversa: volver a la versión anterior de aplicación solo mientras las migraciones sigan siendo compatibles y no activar simultáneamente workers viejo/nuevo. Una vez escritos snapshots/transiciones/outbox, no borrar datos nuevos para revertir; corregir mediante migración forward auditable. Si falla una validación o aparece una fila no clasificada, pausar la etapa sin forzar constraints ni purgas.

## Cierre

- D0-1–D0-12 aprobadas; migración y contratos revisados, sin snapshots históricos ficticios.
- Todos los comandos/worker usan agregado, casos de uso y eventos aprobados; no quedan dos lifecycles activos.
- Revisión independiente sin P1/P2 bloqueantes; riesgos restantes tienen owner y fase destino.
