# Misión 9 — Integración, calidad de experiencia y cierre

## Objetivo

Cerrar el rediseño por flujos, retirar implementaciones visuales duplicadas y registrar las brechas que dependen del backend.

## Trabajo

- revisar navegación completa por rol, deep links y rutas no encontradas;
- comprobar responsive, teclado, foco, contraste, formularios y estados de carga/error/vacío;
- revisar cache e invalidación al cambiar tenant, sesión, oferta, agenda o cita;
- revisar nombres de carpetas y eliminar duplicaciones sólo tras confirmar cero consumidores;
- comprobar que DTOs públicos/privados/admin permanecen separados;
- documentar deuda pendiente y contratos aún sujetos a fases backend.

## Payments — integración y aceptación sandbox (Misión 5 backend)

**Estado de cierre:** cerrada con deuda aceptada. Payments backend queda funcionalmente validado en sandbox; la aceptación completa de UX frontend permanece documentada como deuda técnica pendiente abajo.

El inicio de Checkout ya está conectado desde `BookingFlowModal.tsx` y `BookingModal.tsx`: ambos crean o recuperan el mismo hold idempotente y redirigen a Mercado Pago. La clave se conserva al volver; `/payments/checkout/return` consulta el hold y el estado de pago al backend, ignora el `result` del redirect y solo elimina la clave al confirmar que el hold terminó (`CONSUMED` o `EXPIRED`).

### Escenarios verificados en backend sandbox (`MXN` + webhook firmado `PROCESSED`)

- **Pago aprobado (`APPROVED`):** webhook firmado procesado (`PaymentWebhookInbox=PROCESSED`), `BookingHold=CONSUMED`, `PaymentIntent=RESOLVED`, `Appointment` creada en `CONFIRMED` y monto/moneda `750.00 MXN`.
- **Pago rechazado (`REJECTED`):** webhook firmado procesado con `providerPaymentId` real, `PaymentAttempt=REJECTED` y sin `Appointment` creada.
- **Pago pendiente real (`PENDING`):** webhook firmado procesado con `providerPaymentId` real, `PaymentAttempt=PENDING`, `BookingHold=HELD`, `PaymentIntent=OPEN` y sin `Appointment` creada.
- **Criterios unitarios del retorno:** `checkout-return-state.test.mjs` verifica presentación de estados, bloqueo ante `RECONCILIATION_REQUIRED` y redirección autenticada al panel correspondiente.

### Deuda técnica y pendientes para cerrar aceptación frontend

- **Retorno real por HTTPS desde Mercado Pago Checkout Pro:** validar en entorno HTTPS (`auto_return: "approved"` y retorno manual con *"Volver al sitio"* en rechazo/pendiente) que Checkout Pro aterriza en `/payments/checkout/return` y no solo mediante historial del navegador.
- **Reintento sobre hold rechazado vigente (`HELD`):** probar en vivo el botón *Reintentar pago* desde `/payments/checkout/return` antes de que expire la retención de 10 minutos.
- **Cobertura en ambos flujos de reserva:** confirmar el retorno en `BookingFlowModal.tsx` (activo en `/client/booking`) y decidir retiro o enrutamiento de `BookingModal.tsx` (actualmente sin ruta en `AppRouter.tsx`).
- **Resolución dinámica de tenant en frontend:** reemplazar el uso fijo de `VITE_TENANT_ID` por resolución pública por `slug` (o membresía en panel) para operación multi-tenant real.

El criterio de aceptación de Misión 5 es que cada escenario deja el estado esperado en backend y que el webhook/consulta autoritativa, no los parámetros de retorno del navegador, determina si se consumió el hold y se creó la cita.

## Criterios de cierre

- Cada flujo prioritario tiene inicio, éxito, error y recuperación coherentes.
- No quedan pantallas críticas que llamen endpoints con contrato no documentado.
- La app sigue compilable y las verificaciones definidas por la misión pasan.
- El cierre no declara terminadas Fases 5–10 del backend ni convierte UI en autoridad de negocio.
- La integración inicial de Checkout y la validación de estados en backend no se confunden con el cierre completo de UX frontend: la aceptación frontend permanece abierta hasta cubrir retorno HTTPS real desde Checkout Pro, reintento en hold `HELD` y resolución dinámica de tenant.
