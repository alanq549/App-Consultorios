# Misión 3 — Lifecycle y políticas

## Estado de implementación

**`CLOSED / CODE REVIEW APPROVED` (2026-11-19).** Veredicto final del code reviewer recibido. Lifecycle de cita, cancelación del cliente, worker y política de pago están implementados. Se añadió persistencia/migración append-only para auditoría, endpoints de cambio/lectura y allowlist explícita para `APPOINTMENT_PAYMENT_AUDIT_READ`. La prueba de concurrencia PostgreSQL usa dos `PrismaTransactionRunner` independientes y una barrera tras la lectura inicial para que ambos comandos observen `PENDING` antes del compare-and-set; luego verifica estado y auditoría tras ambos commits. La suite se ejecutó contra la base Neon desechable `appointments_test`, con host fijado y distinto al de aplicación: migraciones aplicadas; cinco integraciones de pago/auditoría, incluidas atomicidad/rollback, replay, carrera, capability/paginación, `TRUNCATE` y autorización/registro vía HTTP, pasaron. También pasaron las tres pruebas PostgreSQL de lifecycle/worker, dos pruebas HTTP de contrato, nueve unitarias y el build. Los fixtures que contienen auditoría append-only se conservan en la base desechable. Misión 4 queda habilitada.

## Contrato HTTP añadido

- `PATCH /api/appointments/:id/payment`: profesional titular; body `{ status, reasonCode, commandId }`, con `commandId` UUID estable para reintentos. Respuesta `{ payment, replayed }`.
- `GET /api/appointments/:id/payment-audit?limit=25&cursor=<id>`: profesional titular o usuario enumerado en `APPOINTMENT_PAYMENT_AUDIT_READ_USER_IDS` (IDs separados por coma); registra la lectura como evento `READ`. Devuelve `{ events, nextCursor }`, con máximo 100 transiciones por página. Los eventos `READ` quedan auditados pero nunca aparecen en el historial devuelto. El acceso no se concede por rol genérico.
- La tabla `AppointmentPaymentTransition` conserva eventos junto a la cita; la migración instala triggers que rechazan UPDATE, DELETE y TRUNCATE.

## Objetivo

Convertir estados y permisos en reglas del dominio que no dependan del orden de rutas o del worker.

## Archivos a crear/tocar

- `appointments/domain/`: agregado `Appointment`, estados, reglas de transición y errores.
- DTOs de comandos y casos de uso; ajustar enum/migración solo si D0 lo requiere.
- Matriz de autorización en HTTP/application y port para `APPOINTMENT_PAYMENT_AUDIT_READ`; coordinar contrato de pagos sin importar Notifications.

## Reglas

- Escribir una tabla estado origen → destino, actor autorizado, precondiciones y efecto antes de codificar.
- Propuesta D0-7: `PENDING→CONFIRMED` profesional dueño antes del inicio; `PENDING/CONFIRMED→CANCELLED` por cliente participante o profesional dueño solo si faltan al menos 24 h (incluido exactamente 24 h); cliente usa `POST /:id/cancel`, profesional la ruta existente. Worker cancela `PENDING` con `startsAt<=now` y completa `CONFIRMED` con `endsAt<=now`.
- Matriz de comandos aprobada (todos usan `startsAt/endsAt` UTC de Fase 6 y comparación atómica de estado esperado):

| Agregado / origen | Destino | Actor y precondición |
|---|---|---|
| Appointment `PENDING` | `CONFIRMED` | Profesional dueño; `now < startsAt`. |
| Appointment `PENDING` o `CONFIRMED` | `CANCELLED` | Cliente participante o profesional dueño; `startsAt - now >= 24 h`. |
| Appointment `PENDING` | `CANCELLED` | Worker sistema; `startsAt <= now` (excepción automática al cutoff de cancelación). |
| Appointment `CONFIRMED` | `COMPLETED` | Worker sistema; `endsAt <= now`. |
| Payment `PENDING` | `CONFIRMED` / `FAILED` | Profesional dueño; recepción manual / intento fallido con reasonCode. |
| Payment `FAILED` | `CONFIRMED` | Profesional dueño; recepción posterior con reasonCode. |

Todo destino no listado se rechaza; `CANCELLED` y `COMPLETED` son terminales, y `payment` no se deriva de lifecycle. Cutoff y reloj se evalúan dentro de la transacción usando un `now` UTC capturado por el caso de uso.
- Separar lifecycle de la cita y estado de pago; cancelar no implica reembolso sin regla aprobada.
- Guest no puede consultar ni cancelar en autoservicio; el profesional dueño puede operar la cita guest. No reprogramar ni cancelar tardíamente en Fase 7. Cancelación no cambia payment ni emite reembolso.
- `CANCELLED` y `COMPLETED` son terminales; usar `startsAt/endsAt` de Fase 6 para cutoffs/worker.
- Pago: `PENDING` sin pago; profesional dueño registra `PENDING→CONFIRMED` (recepción manual) o `PENDING→FAILED` (intento fallido), y `FAILED→CONFIRMED` si se recibe después. `CONFIRMED` terminal. Persistir auditoría append-only con actor, reasonCode y fecha en la misma transacción del cambio, según D0-8 aprobado en [01-DECISIONES.md](01-DECISIONES.md); acceso por profesional dueño o capability `APPOINTMENT_PAYMENT_AUDIT_READ`, sin gateway/refunds ni transición automática al cancelar.

## Aceptación

- Pruebas unitarias de toda transición permitida/prohibida y de carreras sobre el mismo estado.
- Pruebas DB verifican que cada cambio de `payment` y su auditoría append-only se confirman juntos, con `commandId` duplicado/idempotente, actor/reasonCode y carrera de dos comandos sobre el mismo estado.
- Pruebas HTTP verifican que `APPOINTMENT_PAYMENT_AUDIT_READ` permite solo la audiencia concedida, que la consulta queda auditada y que los DTOs públicos no contienen el log.
- El estado de pago no autoriza por sí solo una transición de la cita.
- Pruebas cubren matriz completa por actor, cutoff exacto de 24 h, cita guest y consistencia ante carreras worker/HTTP.
- Cambios del contrato/API y compatibilidad quedan documentados; gateway/refunds fuera de alcance salvo decisión D0.
