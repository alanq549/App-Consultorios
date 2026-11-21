# Payments — Webhooks, idempotencia y estado

## Ingesta segura

- Ruta pública dedicada, solo TLS en ambientes desplegados, límite de tamaño y rate limit; no usar sesión de usuario.
- Verificar firma `x-signature`/`x-request-id` con secret y canonicalización según documentación oficial vigente. Comparación en tiempo constante. No aceptar una notificación solo por IP o por `data.id`.
- Persistir `PaymentWebhookInbox` con proveedor, request/event ID, resource ID, receivedAt, firma verificada, estado de procesamiento y hash del payload mínimo. Unicidad por proveedor + evento/resource según contrato soportado.
- Para una notificación de pago, antes del ACK consultar el recurso con API Mercado Pago server-to-server y validar merchant/cuenta, estado, `external_reference`, amount, currency e intento asociado. El body firmado del webhook es un aviso, no autoridad de estado.
- Si la consulta confirma `APPROVED`, resolver la referencia al intent/appointment y, en una sola transacción que usa el mismo lock/versionado por cita que checkout, insertar/deduplicar inbox y persistir `RECONCILIATION_REQUIRED` (o bloqueo equivalente) antes de responder `2xx`. La restricción durable debe estar visible para el guard de elegibilidad de checkout. Solo después de ese commit se permite procesamiento async de la auditoría detallada, conciliación adicional y eventos/Notifications.
- El insert durable del inbox sin el bloqueo no basta para ACK de una aprobación: crearía una ventana donde checkout aún puede pasar. Si lookup, correlación, lock o commit fallan, responder no-2xx para que el proveedor reintente; mantener alerta/backoff y no avanzar a procesamiento ACKable hasta confirmar persistencia atómica. No responder `2xx` por un simple enqueue en una cola independiente.
- Notificaciones repetidas cuyo `eventId/resourceId` ya fue procesado se responden idempotentemente, pero primero se verifica que inbox y bloqueo requerido quedaron comprometidos; no duplicar alertas/transiciones. Eventos firmados que se comprueban no relacionados con un intento conocido se guardan en quarantine durable y se alertan antes del ACK, sin mutar citas.
- Firma inválida se rechaza. Si la API de proveedor no está disponible o no permite identificar de forma inequívoca el intento, no se puede afirmar `APPROVED`: mantener evento reintentable y no ACKearlo; no liberar elegibilidad por ausencia de datos.
- El procesamiento posterior al ACK es para pasos que ya no pueden abrir la carrera de elegibilidad: completar conciliación/auditoría, proyección Appointment según D-PAY-11/D0-8, publicación outbox y Notifications.
- Guardar payload bruto solo si retención/privacidad lo aprueba; propuesta preferida: guardar headers de firma estrictamente necesarios/hash, provider ID, tipo y metadata mínima, no cuerpo completo.

## Máquina de estados de PaymentAttempt (propuesta)

El estado de creación/resultado del proveedor pertenece a `PaymentAttempt`; `OUTCOME_UNKNOWN` no es estado de `PaymentIntent` ni de `Appointment.payment`. `PaymentIntent` conserva el estado de elegibilidad, distinto del ciclo de vida del proveedor: `OPEN` (operación sin resolver, bloquea), `RECONCILIATION_REQUIRED` (discrepancia/riesgo financiero, bloquea) o `RESOLVED` (sin riesgo conocido, no bloquea). Checkout consulta todos los intents y bloqueos de la cita bajo la misma coordinación/versionado; basta un intent `OPEN`/`RECONCILIATION_REQUIRED` para impedir otra apertura.

| Origen PaymentAttempt | Destino | Fuente |
|---|---|---|
| `CREATING` | `PENDING` | Preferencia creada y su referencia persistida |
| `CREATING` | `OUTCOME_UNKNOWN` | Timeout/respuesta perdida o ilegible; estado local recuperable, no equivale a fallo provider |
| `OUTCOME_UNKNOWN` | `PENDING` | Recuperación idempotente/lookup encuentra la preferencia original |
| `OUTCOME_UNKNOWN` | `FAILED` | Solo evidencia durable y auditada confirma que el provider no creó el recurso y no hubo cobro |
| `PENDING` | `APPROVED` / `REJECTED` / `CANCELLED` / `EXPIRED` | Snapshot consultado server-to-server |
| Estado final | Igual estado | Reconciliación duplicada, idempotente |
| `REJECTED`/`CANCELLED`/`EXPIRED` | Nuevo intento | Crear otro intento explícito; no mutar histórico |
| `APPROVED` | Refund/chargeback | Fuera de MVP; requiere modelo y decisión propios |

Las transiciones del intent se derivan de sus attempts: `OPEN` mientras haya algún `CREATING`, `OUTCOME_UNKNOWN` o `PENDING`; pasa a `RESOLVED` solo al persistir una resolución terminal verificable y aprobarse que no queda riesgo de cobro/conciliación. Una transición terminal del attempt actualiza su estado y el del intent en la misma transacción, con compare-and-set/version; no hay un proceso que pueda liberar la elegibilidad actualizando solo una de las dos filas. Si llega una aprobación provider válida después de que su intent estaba `RESOLVED`, el camino síncrono de ingesta descrito arriba cambia el intent a `RECONCILIATION_REQUIRED` bajo el lock/versionado por cita y persiste el bloqueo financiero durable antes de ACK; `RECONCILIATION_REQUIRED` vuelve a bloquear nuevos checkouts aunque el intento local ya se hubiera resuelto.

La marca de reconciliación se mantiene hasta que el provider se consulte server-to-server y una resolución operativa autorizada, auditada, determine que no hay riesgo pendiente (o aplique una disposición aprobada). No se libera por timeout, ausencia de webhook, cierre de alerta ni por cambiar el estado de Appointment; refunds no se infieren. Si otro intent está en curso cuando llega la aprobación tardía, marcar también ese flujo como no entregable al usuario, solicitar cancelación al provider si está soportada y conservar sus referencias para reconciliar posibles cobros. El handler de checkout comparte el lock por cita y no devuelve URL si el bloqueo ganó la carrera.

`PaymentAttempt.OUTCOME_UNKNOWN` mantiene `PaymentIntent.OPEN`, conserva la reserva de elegibilidad y bloquea cualquier otro intento. Reintentar `createCheckout` solo con la misma clave persistida y únicamente tras verificar la garantía del provider para esa operación; si no está disponible, usar lookup oficialmente soportado o escalamiento operativo. Nunca convertir un timeout por sí solo en `FAILED` ni tomar ausencia de webhook como prueba de inexistencia.

## Integración a Appointments

- PaymentIntent y sus intentos son la fuente del detalle proveedor; `Appointment.payment` sigue siendo proyección compatible de D0-8.
- `APPROVED` solo puede actualizar Appointment después de comprobaciones server-side; en una transacción a través de `AppointmentPaymentPort`, escribir transición con `actorType=PROVIDER`/`SYSTEM`, actorRef estable, provider reference, reasonCode y commandId idempotente.
- Rechazo/expiración se mapea a `FAILED` solo si la decisión D-PAY-11 lo aprueba; mantiene Appointment lifecycle independiente.
- Aplicar la transición provider mediante la misma coordinación/lock/CAS que serializa checkout y cambios manuales. Si la cita ya está `CONFIRMED` por recepción manual, conservar el estado y la auditoría de Appointment, registrar el estado `APPROVED` real del provider y abrir una alerta/caso de posible doble cobro. No borrar ni fingir el pago externo, no mutar la transición terminal y no emitir refund automático sin política aprobada.
- Una aprobación tardía para un intent previamente `RESOLVED` marca ese intent `RECONCILIATION_REQUIRED` —o una entidad de bloqueo equivalente única por cita— y bloquea nuevos checkouts hasta resolución auditada. El bloqueo se escribe en la transacción de ingesta antes del ACK, no en el worker asíncrono. Esta condición es independiente de `Appointment.payment`, que no se revierte ni se usa como único guardián de elegibilidad.
- No autoconfirmar ni cancelar Appointment por un webhook de pago. No iniciar reservas con cobro obligatorio hasta definir slot-hold/TTL y política para abandono de checkout.
- Para BookingHold obligatorio, un webhook aprobado no consume por sí solo el hold ni libera el slot. El coordinador debe validar `approvedAt <= heldExpiresAt`, que el hold siga `HELD/EXPIRY_PENDING`, que no haya sido liberado/reasignado y que el timestamp actual sea anterior a `expiryPendingUntil`. Si la consulta ocurre después de `expiryPendingUntil`, el bloqueo `RECONCILIATION_REQUIRED` impide consumo aunque el pago tenga timestamp previo; no desplaza ni reabre el slot.
- Emitir `PaymentApproved`/`PaymentFailed` por outbox propio para consumidores downstream, incluyendo Notifications. No llamar Notifications ni email desde webhook/transacción.

## Aceptación

- Firma válida/inválida, replay exacto, reordenamiento, duplicación concurrente, timeout y resource ID ausente.
- No se cambia estado ante merchant, amount, currency o external reference discrepantes.
- Provider acepta la creación de preferencia pero la respuesta se pierde: no se crea una segunda preferencia; la misma clave recupera el mismo ID si el provider garantiza idempotencia, o el intento permanece `OUTCOME_UNKNOWN`/bloqueante hasta reconciliación auditada.
- Persistir `PaymentAttempt.OUTCOME_UNKNOWN` conserva `PaymentIntent.OPEN`; una transición parcial/crash no libera elegibilidad. La resolución verificada actualiza ambas entidades atómicamente y solo entonces permite evaluar una nueva operación conforme a la política aprobada.
- Un webhook aprobado después de `PaymentIntent.RESOLVED` reabre el bloqueo como `RECONCILIATION_REQUIRED`; ninguna ruta de checkout puede abrir o devolver una preferencia mientras exista ese bloqueo. Tras la resolución autorizada, el bloqueo solo se libera con actualización auditada y control de concurrencia.
- El handler no responde `2xx` al webhook `APPROVED` hasta confirmar durablemente inbox + bloqueo bajo el lock por cita; fallas de lookup/correlación/commit no ACKean. Después del ACK, el worker puede continuar conciliación y notificaciones sin crear una ventana de checkout.
- Crash después de inbox commit y antes de procesar recupera el evento; crash después de transición y antes de ACK no duplica audit/evento.
- Webhook aprobado repetido o tardío tras confirmación manual conserva una sola transición terminal de Appointment y un registro idempotente del pago/provider, y genera una sola alerta de conciliación; la llegada tardía no depende del orden de eventos.
- Test proveedor falso prueba estados; sandbox manual verifica webhook, credenciales de prueba y Checkout Pro sin datos reales.
- Alertas de webhook inválido, backlog, fallo provider, mismatch y conciliación vencida; logs sin tokens/PII.
