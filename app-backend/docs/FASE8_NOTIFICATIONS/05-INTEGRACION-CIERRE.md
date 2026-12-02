# Misión 4 — Integración y cierre

## Objetivo

Retirar dependencias legacy de Notifications, activar consumers/canales con recuperación controlada y cerrar la fase con contratos y observabilidad verificables.

## Consumidores a migrar

- `src/modules/catalog/infrastructure/adapters/notifications-service.adapter.ts`
- `src/app.wiring.ts` (adapter temporal inline de Catalog)
- `src/modules/auth/auth.service.ts`
- `src/modules/reviews/reviews.service.ts`
- `src/modules/admin/admin.controller.ts`
- `src/modules/appointments/infrastructure/prisma/prisma-outbox-notification-consumer.ts`

Inventariar las invocaciones exactas antes de migrar; separar aquellas llamadas que deben ser parte de la misma transacción de negocio de los side effects que pasarán a eventos. No mover un envío a async si el caller depende legítimamente de su resultado sin documentar el cambio.

## Secuencia de despliegue/reversa

1. Aprobar D8; tomar conteos de Notification por tipo, dueño, `sourceEventId` y lectura; respaldar/observar constraints.
2. Desplegar schema expand-only, inbox y jobs de canal sin cambiar el consumer activo.
3. Activar shadow validation y consumer group; confirmar compatibilidad de payload/eventVersion.
4. Cambiar un tipo/productor por etapa, asegurando un único writer lógico por event type.
5. Habilitar email solo tras aprobar consentimiento, plantillas, secretos SMTP y prueba de sandbox; inicialmente con destinatarios internos controlados.
6. Verificar métricas, DLQ/redrive, lecturas/mark-read por usuario y rollback de aplicación compatible.
7. Eliminar wrappers legacy solo cuando no haya llamadas ni jobs pendientes; registrar resultados finales.

Reversa: volver al consumer previo mientras schema siga expand-only. No eliminar inbox ni registros nuevos; al pausar un consumer, dejar entradas pendientes durables y alertar. No operar dos consumidores que generen la misma notificación sin la misma clave de idempotencia.

## Validación de cierre

- Unit/domain, application/ports, Postgres/Redis integration, HTTP y concurrencia.
- `npx tsc --noEmit`, `npx vitest run`, `npm run build`, `git diff --check`.
- Dependency tests: dominio/aplicación no importan Prisma, Express, `NotificationService` estático ni implementaciones de canales.
- Auditoría de búsqueda: no quedan llamadas directas fuera de adapter temporal declarado; no hay `markAsRead` por ID sin ownership.
- Reviewer independiente no encuentra P1/P2 bloqueantes; riesgos restantes tienen owner/fecha.

## Estado de cierre — 2026-12-02 (Cerrada técnicamente; cutover en Render pendiente)

- Código de Misión 1–4 y los workers de PostgreSQL/Outbox están implementados y migrados; el canal email permanece apagado por defecto según D8-5 hasta configurar secretos SMTP y allowlist.
- Migración expand-only `20261201150000_notifications_phase8` aplicada en `appointments_test` y en `neondb` (`npx prisma migrate deploy`, 22/22 migraciones al día).
- Verificación ejecutada tras el último cambio (`2026-12-02`):
  - `npx tsc --noEmit`, `npx tsc -p tsconfig.build.json --noEmit` y `npx prisma validate`: 0 errores.
  - Integración PostgreSQL + Redis (`RUN_NOTIFICATION_INTEGRATION=1`, `RUN_OUTBOX_INTEGRATION=1`): **18/18 aprobadas** (`notifications.service.unit.test.ts` 7/7, `notification-delivery-retention.integration.test.ts` 3/3, `appointment-outbox-dispatcher.integration.test.ts` 8/8).
  - Unitarios afectados en Catalog, Profiles y Auth: **37/37 aprobadas**.
  - Revisión de `src/middlewares/role.middleware.ts`: sin hallazgos.
  - `git diff --check`: sin errores.
- **Pendiente operativo:** realizar el push/despliegue en Render y confirmar en runtime métricas, observación de DLQ y reversa si se habilita email/cutover en vivo.
