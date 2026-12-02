# Misión 3 — Contrato HTTP de notificaciones

## Rutas existentes

Preservar temporalmente:

- `GET /api/notifications`
- `PUT /api/notifications/:id/read`
- `PUT /api/notifications/read-all`

La compatibilidad de respuestas se mantiene mientras se migra el frontend. El listado se pagina en DB; no cargar el historial completo.

## Seguridad obligatoria

- Todas las operaciones obtienen `userId` del actor autenticado.
- En notificaciones tenant-scoped, el API exige una membresía `TenantMembership` activa del actor y un tenant activo, limita operaciones al `tenantIdSnapshot` seleccionado por `X-Tenant-ID` y filtra por `userId` del actor. La falta o revocación de membresía responde 403. Sin selector muestra únicamente registros personales/globales (`tenantIdSnapshot = null`).
- Lectura: `WHERE userId = actorId`, opcionalmente junto al tenant autorizado.
- Marcar una notificación: escritura atómica `UPDATE ... WHERE id = notificationId AND userId = actorId`; ID ajeno y no existente devuelven una respuesta indistinguible para evitar enumeración.
- `read-all` modifica exclusivamente filas no leídas del actor.
- Nunca aceptar `userId`, `tenantId`, `sourceEventId` ni canal de entrega desde body/query como autoridad.
- DTO omite datos privados de proveedor, direcciones email, tokens, payloads originales y errores internos.

## Paginación recomendada

Introducir `/api/notifications/v2`: `{items,nextCursor}` con keyset estable `(createdAt DESC,id DESC)`, default 25 y máximo 100. Cursor v1 HMAC firmado; rechazar cursor inválido/alterado y límites fuera de rango. Persistir `audienceScope`/`tenantIdSnapshot` según D8-3; exponer `tenantIdSnapshot` en DTO solo si el cliente necesita mostrar el contexto, nunca como selector de acceso.

## Aceptación

- Pruebas HTTP: usuario A no lee ni modifica notificación de B; tenant distinto no filtra registros.
- Cobertura de los tres endpoints legacy, pagina vacía/continuación, empates de fecha, cursor inválido y límites.
- Compatibilidad frontend documentada antes de cambiar shape o ruta.
