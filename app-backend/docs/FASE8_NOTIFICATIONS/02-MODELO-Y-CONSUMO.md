# Misión 1 — Modelo y consumo de eventos

Los productores que ejecutan una operación de negocio transaccional insertan la fila de
`NotificationProducerEvent` en **esa misma transacción**, pasando el `TransactionContext`
por `NotificationEventPublisherPort`. Si la inserción del outbox falla, la operación de
negocio también se revierte. El publisher no realiza entregas externas síncronas.

## Objetivo

Hacer que Notifications sea dueño de la materialización de hechos en notificaciones y de su deduplicación, sin depender de un include/repository de otro contexto.

## Archivos/componentes

- `src/modules/notifications/domain/`: `Notification`, audiencia, preferencias y políticas de eventos.
- `application/ports/`: `NotificationRepository`, `NotificationEventInbox`, `DomainEventConsumer`, `NotificationChannel`.
- `application/use-cases/`: `HandleNotificationEvent`, `CreateInAppNotification`.
- `infrastructure/`: repositorio Prisma, Redis Streams consumer y adapters de evento.
- Schema/migración para inbox, `tenantIdSnapshot` y constraints aprobadas.
- `appointments/infrastructure/`: retirar `PrismaOutboxNotificationConsumer` solo al terminar cutover coordinado.

## Contrato propuesto

- Envelope versionado v2: `{eventId,eventType,eventVersion,aggregateId,aggregateVersion,eventOrdinal,occurredAt,audienceScope,tenantIdSnapshot,payload}`. `audienceScope` es `TENANT`, `PERSONAL` o `GLOBAL`; `tenantIdSnapshot` es propiedad obligatoria nullable: debe ser no nula para `TENANT` y nula para `PERSONAL`/`GLOBAL`. Validar ambos campos por schema de versión y rechazar combinaciones inválidas/campos sensibles desconocidos. No usar `tenantId` libre del payload como autoridad.
- Para eventos de Appointment, el productor copia `tenantIdSnapshot` desde el snapshot persistido de la cita dentro del mismo contrato/outbox durable; no lo obtiene del request, de la afiliación actual ni de una lectura diferida durante consumo. Los destinatarios siguen derivándose de datos de evento aprobados.
- Compatibilidad legacy: eventos v1 sin scope solo se aceptan durante una ventana de migración controlada. Antes del cutover, clasificar cada tipo de evento como tenant-scoped, personal o global. Enriquecer los tenant-scoped con el `tenantIdSnapshot` persistido de su Appointment y guardar el resultado en una fuente durable antes de procesarlos; drenar los eventos legacy ya publicados o resolverlos mediante ese mismo snapshot persistido. Si no puede probarse el scope o el snapshot falta, poner el evento en quarantine y alertar, sin inferir tenant desde afiliaciones actuales ni materializar notificación tenant-scoped. Eventos personales/globales se normalizan explícitamente a su scope con `tenantIdSnapshot=null`.
- Si Redis Streams se aprueba como transporte durable, el consumidor reclama stream entry con consumer group, procesa en transacción: inserta inbox unique, crea notificaciones destinatarias con `sourceEventId`, encola entregas por canal; commit antes de `XACK`. Verificar persistencia/retención/claim de pending entries y replays; si no se puede garantizar, consumir desde una relay/inbox durable basada en DB antes de marcar el source event entregado.
- Si `eventId` ya existe como procesado, confirmar/ACK sin repetir efectos. En errores transitorios, no ACK o reprogramar según la política aprobada. Payload inválido va a quarantine/DLQ con código/error acotado y alerta; nunca descartar silenciosamente.
- Cuarentena conserva una fila en `NotificationEventInbox` y lleva el Appointment Outbox a `DEAD` con `NOTIFICATION_EVENT_QUARANTINED`; alertar y redrivear solo por la ruta administrativa auditada existente. En replay autorizado, la audiencia se vuelve a enriquecer desde el snapshot persistido del Appointment; el replay puede promover la misma fila inbox a `PROCESSED` con la misma clave idempotente. Si no existe snapshot autoritativo, permanece en DLQ para reparación explícita.
- Derivar destinatarios de datos de evento aprobados; no confiar en user IDs arbitrarios aportados por un cliente. No poner notas, email/teléfono ni snapshot comercial completo en el stream si no se necesita para redactar la notificación.
- La notificación guarda el tenant de origen; todo query usuario usa `userId` actor y, si está scoped, comprueba el tenant autorizado sin relocalizar registros antiguos.
- Se conserva la clave idempotente ya existente `(sourceEventId,userId)` y se agrega unicidad al job de entrega por event/recipient/channel/template version.

## Migración gradual

1. Añadir tablas/columnas aditivas y adapters Notifications; no retirar el handler actual.
2. Suscribir consumer nuevo en modo shadow que valide envelope y compare conteos sin enviar canal externo.
3. Habilitar por tipos de evento uno a uno; asegurar que solo uno de los consumers materialice notificaciones in-app en cada etapa.
4. Apagar consumer directo de Appointments para los tipos migrados; no quitar el publisher/outbox de Appointment.
5. Migrar productores de llamada directa a ports o eventos específicos. Mantener adaptadores temporales solo en infraestructura/composition root, con owner/fecha de retiro.

Estado de implementación 2026-12-01: los productores Auth, Catalog, Admin y Reviews ahora publican a `NotificationProducerEvent` por `NotificationEventPublisherPort`; el worker PostgreSQL crea inbox/notificación con deduplicación. El consumer de Appointment vive bajo Notifications y se inyecta desde el composition root del productor.

## Aceptación

- Dos consumidores concurrentes procesan el mismo `eventId` y dejan una sola notificación/job.
- Crash antes del commit reintenta sin efecto parcial; crash después del commit y antes del ACK deduplica correctamente.
- Evento de tenant A no genera notificación visible a usuario/tenant B; payload de cliente malicioso no determina destinatarios.
- Contrato v2 rechaza `TENANT` sin tenant y `PERSONAL`/`GLOBAL` con tenant; prueba que los eventos de Appointment toman el valor histórico persistido. Evento legacy sin tenant solo se procesa tras enriquecimiento verificable; ausencia de evidencia lo manda a quarantine.
- Evento malformado produce quarantine y alerta, no ACK exitoso.
- Tests con PostgreSQL y Redis reales (si Redis es el transporte aprobado) cubren consumer groups, pending entries, takeover/reclaim, persistencia/replay y deduplicación.
