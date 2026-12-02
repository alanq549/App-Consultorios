# Misión 2 — Canales y entrega

## Semántica de entrega email

SMTP ofrece semántica **at-least-once**, no exactly-once. El header de idempotencia da
trazabilidad, pero SMTP no garantiza deduplicación. Si un servidor acepta el correo y se
pierde la respuesta, el timeout puede causar un reintento y un correo duplicado. El worker
valida y renueva el lease justo antes de invocar el canal; si ya detectó que perdió el lease,
no inicia el envío. Un lease aún puede vencer durante una llamada SMTP lenta. Email sigue
apagado por defecto; solo se habilita por categorías aprobadas, consentimiento registrado y
aceptación explícita de esta posibilidad de duplicados.

## Objetivo

Separar el hecho de crear una notificación del envío por canal. Un proveedor lento o caído no bloquea la transacción de negocio ni la materialización in-app.

## Modelo sugerido

- `Notification`: registro in-app por usuario, source event, tenant de origen, categoría, texto seguro, estado de lectura y timestamps.
- `NotificationDelivery`: destinatario, canal (`EMAIL`), template/version, estado (`PENDING`, `LEASED`, `DELIVERED`, `DEAD`, `SUPPRESSED`), `nextAttemptAt`, contador, lease token/expiry y error code sanitizado.
- `NotificationDeliveryAttempt`: append-only por generación/intento con resultado y fechas; no persistir body completo del email ni secretos.
- `NotificationPreference`: usuario/canal/categoría y consentimiento/updatedAt; reglas de categorías esenciales aprobadas por producto/privacidad.
- Un evento puede dar lugar a una fila in-app y, si corresponde/preferencia/consentimiento lo permite, a un job email independiente.
- `NotificationDelivery.notificationId` tiene FK a `Notification` con `ON DELETE CASCADE`, evitando jobs huérfanos. Cuando se habiliten retenciones automáticas, se eliminan primero intentos/entregas con más de 30 días y después notificaciones con más de 12 meses; la cascada es protección final. Actualmente no hay borrado automático habilitado.
- Email queda apagado salvo `NOTIFICATIONS_EMAIL_ENABLED=true`, categorías aprobadas en `NOTIFICATION_EMAIL_APPROVED_TYPES` y consentimiento explícito (`NotificationPreference.enabled` + `consentAt`). SMTP se configura con `SMTP_HOST`, `SMTP_PORT`, `MAIL_USER`, `MAIL_PASS` y `MAIL_FROM`. Sin allowlist legal/privacidad no se encolan mensajes.
- El worker procesa un máximo de 5 entregas por lote, usa leases de 60 s renovados cada 20 s y hasta 8 intentos con equal jitter de 5 s a 1 h. Si SMTP acepta el mensaje pero el worker pierde la confirmación, la garantía es at-least-once; la clave de idempotencia se envía como header, pero SMTP no promete deduplicación.
- `POST /api/notifications/admin/outbox/:eventId/redrive` y `POST /api/notifications/admin/deliveries/:id/redrive` requieren rol ADMIN y motivo; cada redrive crea auditoría y abre una nueva generación.

## Ports y adapters

- `NotificationChannel.send(message, idempotencyKey)` no depende de Nodemailer.
- `EmailChannel` inicial adapter SMTP/Nodemailer, configurado por secretos de entorno y plantillas versionadas.
- In-app es persistencia de Notification, no un email adapter.
- La resolución de email pasa por un port de Identity; no leer `User` por Prisma desde Notifications ni copiar direcciones a mensajes/Redis.
- No habilitar canales que no estén configurados; error de configuración al arranque o estado operacional explícito, nunca fallback silencioso.

## Retry y operación

- Seguir los límites aprobados en D8-7; lease con fencing, reclamación DB atómica y reintentos persistidos.
- Errores transitorios reintentan con equal jitter; errores permanentes (destinatario inválido, plantilla inválida) pasan a `DEAD`/`SUPPRESSED` según clasificación explícita.
- Tras agotar intentos, alertar y requerir redrive autorizado auditado. No duplicar entrega cuando el proveedor aceptó el mensaje pero el worker perdió respuesta: usar idempotency key si el proveedor lo soporta; en caso contrario documentar entrega "at least once" y el riesgo residual.
- Métricas: backlog/edad por canal, éxito/fracaso, lease expirado, DLQ, supresión por preferencias, latencia y errores por código; nunca etiquetas con email o PII.

## Aceptación

- Falla de SMTP mantiene in-app y no revierte el evento.
- Reintentos y dos workers concurrentes no producen entregas duplicadas dentro de las garantías reales del proveedor.
- Opt-out aplica a email configurable sin suprimir inbox in-app; consentimiento se puede auditar.
- Plantilla no interpola HTML sin escape y no incluye notas clínicas, tokens, datos de pago ni PII innecesaria.
- Redrive/retención respetan la matriz de aprobación y conservan historial.
# Semántica de entrega email

El envío SMTP es **at-least-once**, no exactly-once. El header de idempotencia sirve
para trazabilidad y deduplicación cuando un proveedor lo soporta, pero SMTP no promete
deduplicarlo. Si el servidor acepta un correo y la respuesta se pierde, el timeout puede
provocar un reintento y un correo duplicado. El worker valida y extiende el lease justo
antes de llamar al canal; aun así, un lease puede expirar durante una llamada SMTP lenta.
Por eso el email continúa desactivado por defecto y solo puede habilitarse por categorías
aprobadas, con consentimiento registrado y aceptando explícitamente esta semántica.
