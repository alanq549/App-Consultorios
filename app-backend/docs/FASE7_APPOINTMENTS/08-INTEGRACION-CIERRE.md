# Misión 7 — Integración y cierre

## Estado

**`IN PROGRESS` (2026-11-20).** Misión 6 quedó `CLOSED / CODE REVIEW APPROVED` con veredicto independiente sin hallazgos bloqueantes. Esta misión permanece abierta hasta completar la validación de integración y recibir su propio code review; no se cerrará por adelantado.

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
