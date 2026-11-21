# Misión 2 — Canales y entrega

## Objetivo

Separar el hecho de crear una notificación del envío por canal. Un proveedor lento o caído no bloquea la transacción de negocio ni la materialización in-app.

## Modelo sugerido

- `Notification`: registro in-app por usuario, source event, tenant de origen, categoría, texto seguro, estado de lectura y timestamps.
- `NotificationDelivery`: destinatario, canal (`EMAIL`), template/version, estado (`PENDING`, `LEASED`, `DELIVERED`, `DEAD`, `SUPPRESSED`), `nextAttemptAt`, contador, lease token/expiry y error code sanitizado.
- `NotificationDeliveryAttempt`: append-only por generación/intento con resultado y fechas; no persistir body completo del email ni secretos.
- `NotificationPreference`: usuario/canal/categoría y consentimiento/updatedAt; reglas de categorías esenciales aprobadas por producto/privacidad.
- Un evento puede dar lugar a una fila in-app y, si corresponde/preferencia/consentimiento lo permite, a un job email independiente.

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
