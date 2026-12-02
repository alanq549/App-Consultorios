# Misión 0 — Decisiones de Notifications

## Estado

**`APPROVED FOR IMPLEMENTATION`**. Aprobación explícita del owner registrada el 2026-12-01. Retención automática y email para categorías sin aprobación legal/privacidad permanecen desactivados.

## Registro de decisiones

| ID | Recomendación concreta |
|---|---|
| D8-1 Ownership | `Notification` y sus entregas son propiedad de `notifications/`; productores publican hechos por outbox/puerto y no llaman al service estático ni escriben tablas de Notifications. |
| D8-2 Fuentes de eventos | Consumir un transporte durable publicado desde outboxes; soportar envelope versionado, deduplicación por `eventId` y quarantine/DLQ de eventos inválidos. Redis Streams se usa con consumer groups solo si persistencia, retención, recuperación de pending entries y replay están configurados y probados; de lo contrario elegir lectura durable desde outbox/relay DB antes del cutover. Empezar por Appointments y migrar Catalog/Profiles/Identity/Reviews por contratos explícitos, no por llamadas Prisma cruzadas. |
| D8-3 Audiencia | In-app es siempre para el usuario destinatario derivado del evento validado. El contrato durable exige `audienceScope` (`TENANT`, `PERSONAL` o `GLOBAL`) y `tenantIdSnapshot` nullable: `TENANT` requiere ID no nulo; `PERSONAL`/`GLOBAL` requieren null. Para citas, obtenerlo exclusivamente del snapshot persistido al reservar, nunca del request ni de afiliaciones actuales. Eventos legacy tenant-scoped sin snapshot requieren enriquecimiento validado antes del cutover o quarantine; no inferirlo durante el consumo. Cambios posteriores de tenant no reubican ni exponen notificaciones históricas a otros miembros. |
| D8-4 Canales | In-app es obligatorio para tipos de negocio aprobados. Email se agrega como canal independiente, transaccional y configurable por plantilla. No introducir SMS/push en esta misión. No enviar secrets, notas clínicas ni PII no necesaria en payloads/logs. |
| D8-5 Preferencias y consentimiento | Persistir preferencias por usuario/canal/tipo. Permitir opt-out de email no esencial; las categorías legalmente/transaccionalmente necesarias y su consentimiento requieren decisión de producto/privacidad antes de enviar. In-app no se apaga por preferencia email. No inferir consentimiento desde la existencia del email. |
| D8-6 Idempotencia | Intake único por `(consumerName,eventId)`; creación in-app única por `(sourceEventId,userId)`; entrega única por `(sourceEventId,userId,channel,templateVersion)`. Replays no vuelven a enviar ni duplican filas. |
| D8-7 Entrega y fallos | Persistir jobs/attempts y leases por canal. Recomendación inicial: poll 1 s, batch 50, lease 60 s con renovación cada 20 s, 8 intentos con equal jitter base 5 s/tope 1 h; fallo final pasa a DLQ por canal, alerta y redrive manual auditado. Fallo de email no revierte notificación in-app ni evento. |
| D8-8 Retención/privacidad | Retener bandeja in-app 12 meses desde creación; entregas y errores detallados 30 días; agregados operativos sin payload hasta 13 meses. Borrado/anonimización se alinea con Identity/retención legal. No guardar contenido de proveedor ni dirección email duplicada innecesariamente en jobs. Los plazos requieren revisión legal. |
| D8-9 HTTP | Mantener GET `/api/notifications`, PUT `/:id/read`, PUT `/read-all`; leer/marcar siempre con `WHERE userId = actor`. Agregar paginación keyset en `/v2` o extensión compatible aprobada; no devolver todas las filas sin límite. |
| D8-10 Migración | Migrar consumidores gradualmente a ports/events, preservar tipos y filas legacy; reconciliar tipos existentes del enum y garantizar que event handler nuevo no compita con el consumer de Appointments durante cutover. |

## Baseline revisado

- `notifications.service.ts` hace consultas Prisma directamente, implementa persistencia in-app y numerosas plantillas inline.
- `notifications.controller.ts` delega lecturas; `markAsRead(id)` actualmente actualiza por ID sin verificar ownership del usuario. Corregir esto en Misión 3.
- `Notification` contiene `userId`, `appointmentId?`, `type`, `title`, `message`, `isRead`, `createdAt` y `sourceEventId?`; hay unicidad `(sourceEventId,userId)`, pero no `tenantIdSnapshot` ni modelo de entrega por canal.
- `PrismaOutboxNotificationConsumer` está dentro de infraestructura de Appointments y crea filas in-app en su ciclo de entrega. No se encontró lector Redis Stream `XREADGROUP/XACK`; el consumer actual directo no prueba procesamiento independiente de Redis.
- El publisher actual hace `XADD`, pero confirmar la política real de persistencia/retención de Redis y la recuperación de stream entries antes de depender de Redis como única copia posterior a marcar el evento de Postgres como entregado.
- `AppointmentCreatedEvent` actual contiene `appointmentId`, destinatarios y profesional, pero no `tenantIdSnapshot`; el envelope/outbox actual no provee un scope durable. El agregado Appointment ya persiste el snapshot de tenant, que debe ser la autoridad al producir el nuevo contrato.
- Catalog adapter y Auth/Reviews/Admin todavía llaman `NotificationService`; migrarlos sin cambiar sus transacciones/side effects por accidente.
- `NotificationType` de Prisma incluye varios tipos de cita, bienvenida, review y sistema; el enum TypeScript manual está desalineado y debe dejar de duplicar el enum de persistencia.
- Nodemailer se usa en Identity; no existe canal de email general de Notifications.

## Decisiones aprobadas

| ID | Estado | Owner | Fecha | Decisión aprobada / alternativa | Evidencia |
|---|---|---|---|---|---|
| D8-1 | APROBADA | Owner (usuario aprobador) | 2026-12-01 | Notifications es dueño de notificaciones/entregas; productores publican eventos por contratos. | Aprobación explícita en conversación |
| D8-2 | APROBADA | Owner (usuario aprobador) | 2026-12-01 | PostgreSQL Outbox es fuente durable MVP; Redis solo tras probar persistencia/recuperación/replay. | Aprobación explícita en conversación |
| D8-3 | APROBADA | Owner (usuario aprobador) | 2026-12-01 | Contrato con `audienceScope` y `tenantIdSnapshot`; legacy incompleto se enriquece con evidencia o cuarentena. | Aprobación explícita en conversación |
| D8-4 | APROBADA | Owner (usuario aprobador) | 2026-12-01 | Canales in-app y email; sin SMS/push. | Aprobación explícita en conversación |
| D8-5 | APROBADA | Owner (usuario aprobador) | 2026-12-01 | Preferencias por canal/tipo; email no esencial requiere consentimiento; categorías sin aprobación legal/privacidad quedan desactivadas. In-app independiente. | Aprobación explícita en conversación |
| D8-6 | APROBADA | Owner (usuario aprobador) | 2026-12-01 | Deduplicar intake, inbox y entrega por evento/destinatario; replay sin duplicados. | Aprobación explícita en conversación |
| D8-7 | APROBADA | Owner (usuario aprobador) | 2026-12-01 | Jobs/leases durables; hasta 8 intentos con jitter; DLQ, alerta y redrive manual auditado. | Aprobación explícita en conversación |
| D8-8 | APROBADA | Owner (usuario aprobador) | 2026-12-01 | Inbox 12 meses, detalle 30 días, agregados 13 meses; sin borrado automático hasta revisión legal/privacidad. | Aprobación explícita en conversación |
| D8-9 | APROBADA | Owner (usuario aprobador) | 2026-12-01 | Preservar rutas, acotar operaciones al actor y agregar paginación keyset compatible. | Aprobación explícita en conversación |
| D8-10 | APROBADA | Owner (usuario aprobador) | 2026-12-01 | Migración gradual, preservar datos, evitar consumers duplicados y reconciliar enums. | Aprobación explícita en conversación |
