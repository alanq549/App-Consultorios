# Payments — Plan de diseño de pasarela

## Propósito y estado

Diseñar un bounded context de pagos desacoplado para pagos de consultas en un SaaS multi-tenant: la plataforma factura el uso del software por separado y el cobro clínico puede corresponder al consultorio o a un profesional independiente según una política aprobada. Mercado Pago es el primer adapter propuesto; Stripe y PayPal son opciones futuras, no parte del primer alcance.

- **`APROBADO PARA IMPLEMENTACIÓN`** desde el 2026-11-21. D-PAY-1 a D-PAY-18 fueron aprobados por el owner; la implementación debe respetar el diseño documentado y no ampliar el MVP.
- Esta propuesta es un track de Payments separado de Fase 8 Notifications; no convierte Notifications en owner de cobros.
- No instalar SDK ni modificar código/schema/migraciones hasta aprobar decisiones de negocio y seguridad en [01-DECISIONES.md](01-DECISIONES.md).

## Verificación del backend actual

Revisados `prisma/schema.prisma`, `appointments/`, dependencias, routes/tests y búsqueda de referencias a Mercado Pago:

- Existe `Appointment.payment` con `PENDING`, `CONFIRMED`, `FAILED`.
- Existe transición manual por profesional dueño y tabla append-only `AppointmentPaymentTransition` con actor, reasonCode, commandId y auditoría de lectura. Esto registra estado/recepción manual, no un instrumento ni una operación de cobro.
- No se encontró modelo `PaymentMethod`, `PaymentIntent`, `Checkout`, `ProviderPayment`, cuenta de proveedor, webhook de pago ni adapter/SDK Mercado Pago.
- `package.json` no declara SDK Mercado Pago. Nodemailer es para email y no representa pasarela.
- Por tanto, **no hay forma de pago/pasarela integrada actualmente** en el backend revisado; solo estado de pago manual.

## Recomendación de límites

Crear `src/modules/payments/` como owner de intents/transacciones, conexiones payee-provider, integraciones y conciliación. El perfil profesional es global y las afiliaciones tienen tenant; no todas las reservas deben asumirse tenant-owned. El receptor se determina por una política comercial aprobada y persistida (`TENANT_COLLECTS`, `PROFESSIONAL_COLLECTS`, `SHARED_REVENUE`) separada de la afiliación y del profesional atendiente. Payment registra el cobro del paciente; CollectionAccount identifica dónde/por quién se recibió; RevenueAllocation describe la distribución económica acordada; Settlement registra su liquidación efectiva. Un tenant/affiliation nulo no basta para decidir. La plataforma no recibe ni distribuye pagos clínicos por defecto. Appointments conserva lifecycle y Payment mantiene su estado financiero; un coordinador usa contratos explícitos. Ningún módulo escribe directamente las tablas internas de otro.

```text
HTTP / Application
  -> Checkout / Refund Use Case
  -> PayeePaymentConfiguration (server-side)
  -> PaymentProviderPort
       -> MercadoPagoCheckoutProAdapter (primero)
       -> Stripe / PayPal adapters (futuros, alcance separado)
  -> PaymentRepository + WebhookInbox (DB)

Mercado Pago webhook
  -> verificación de firma
  -> consulta server-to-server y correlación tenant/merchant
  -> inbox/idempotencia + bloqueo de elegibilidad antes del ACK
  -> reconciliación de estado/outbox
  -> Application Coordinator -> puertos Payments/Appointments
  -> Notifications (asíncrono)
```

La estrategia inicial recomendada es Checkout Pro alojado por Mercado Pago: la app crea preferencia usando monto/moneda del snapshot y redirige; los datos de tarjeta no pasan por nuestro backend. El checkout puede ofrecer instrumentos habilitados para el producto y la cuenta vendedora (por ejemplo tarjetas, transferencias/SPEI o efectivo en México); la app no implementa ni almacena cada instrumento por separado, registra la referencia y el estado del proveedor. Usar credenciales y usuarios de prueba para desarrollo/sandbox. La aprobación se obtiene de webhook autenticado y consulta server-to-server; nunca confiar en el redirect del navegador. La disponibilidad exacta depende de producto, cuenta y país; confirmarla en la documentación vigente.

La conexión, aislamiento de secretos y selección de merchant son por tenant y proveedor. Una interfaz común no elimina diferencias en OAuth/onboarding, refresh/revocación de credenciales, idempotency, webhooks y refunds; validar cada capacidad en su adapter antes de declarar un proveedor soportado.

## Misiones propuestas

1. Validar/evidenciar las decisiones aprobadas D-PAY-1..18 y el modelo por tenant, país, contrato, política de fondos, collection policy, cash receiver y merchant onboarding; resolver requisito de pago, hold, refunds y atribuciones.
2. Diseñar Payment domain, `PaymentProviderPort`, `PayeePaymentConfiguration` para payees TENANT y PROFESSIONAL, conexión segura por payee/provider, `PaymentIntent` y persistencia idempotente.
3. Diseñar y habilitar la reserva temporal coordinada con Scheduling/Appointments antes del flujo de pago obligatorio; aprobado: hold de 10 minutos, ventana adicional `EXPIRY_PENDING` de 15 minutos, preferencias expiradas al límite del hold y una sola liberación bajo lock.
4. Implementar Mercado Pago Checkout Pro para cuentas tenant conectadas, test mode, selección segura del merchant y resultado incierto recuperable. No implementar Stripe/PayPal en esta misión.
5. Implementar webhooks por provider: validación, lookup server-to-server, correlación tenant/merchant y bloqueo durable antes del ACK cuando el pago se aprueba.
6. Coordinar transiciones de Payment y Appointment por casos de uso/puertos explícitos; actor provider/system, auditoría y evento/outbox sin escrituras cruzadas.
7. Operación, seguridad multi-tenant, conciliación, pruebas concurrentes, despliegue gradual y runbooks. Proveedores adicionales requieren alcance y revisión propia.

## Fuera de alcance de primera entrega (salvo aprobación)

- Que la plataforma reciba o distribuya fondos de consultas, marketplace/split payouts o procesar la suscripción SaaS dentro de este bounded context.
- Implementación simultánea de Stripe y PayPal; quedan como proveedores futuros, sujetos a misiones/adapters específicos.
- Captura o almacenamiento de PAN/CVV, tokenización propia, guardar credenciales de tarjeta.
- Reembolsos, chargebacks automatizados, pagos parciales, múltiples monedas.
- Revenue Allocation, Settlement contable/payout, cash settlement ledger, nómina, comisiones SaaS por transacción y distribución automática SHARED_REVENUE.
- Confirmar/cancelar citas mediante mutación directa desde Payments. Cualquier transición post-pago es explícita, coordinada y requiere D-PAY-2/D-PAY-11 aprobadas.

## Puertas de aprobación

El modelo SaaS descentralizado descrito en [01-DECISIONES.md](01-DECISIONES.md) quedó aprobado para implementación el 2026-11-21. Implementar conforme a D-PAY-1..18 y a la temporalidad aprobada de BookingHold. Un hold temporal y la modificación del flujo de reserva son dependencias arquitectónicas: no fingirlos con un timeout sobre la cita actual.
