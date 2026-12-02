# Fase 8 — Plan de obra: Notifications

## Propósito y estado

Convertir Notifications en owner explícito de notificaciones in-app y entregas por canal, desacoplarlo de los módulos productores y consumir eventos de manera durable e idempotente.

- **`APROBADA PARA IMPLEMENTACIÓN`**. Misión 0 aprobada por el owner el 2026-12-01; registro en `01-DECISIONES.md`.
- Implementación de código completa en el workspace; no desplegada ni cortada a producción. El cierre operativo requiere migración expand-only al entorno objetivo y cutover gradual observado.
- Misión 1: productores Auth, Catalog, Admin y Reviews publican por `NotificationEventPublisherPort` hacia PostgreSQL Outbox; el adaptador Appointment está bajo Notifications. Cuarentena, alerta, replay y redrive auditado implementados y probados contra Postgres/Redis de prueba.
- Misión 2: preferencias con consentimiento, jobs, intentos, leases, retry/DLQ/redrive y worker implementados. Email apagado por defecto y solo se enciende por configuración para categorías aprobadas; no hay categorías legales habilitadas por defecto. Sin borrado automático.
- Misión 3: ownership por actor, TenantMembership activa, tenant activo, snapshot y cursor keyset HMAC implementados. Pruebas unitarias y HTTP de Reviews ejecutadas; se conservan las rutas legacy y `/v2`.
- Misión 4: migración y worker listos en código. Integraciones Notifications/Appointment pasaron. La suite global conserva un fallo reproducible en `Profiles/ProfessionalAffiliationAuditHold`, ajeno a Fase 8; no se ejecutó cutover.
- Fase 7 está `CLOSED / APPROVED`; Appointment Outbox es el origen durable de hechos de cita.
- Payments es un bounded context separado. Esta fase no crea checkout, no llama a Mercado Pago y no cambia `Appointment.payment`.

## Contexto y límites

- Owner: `src/modules/notifications/`; `Notification` es una proyección/entrega dirigida a usuarios, no fuente de verdad del lifecycle.
- Productores entregan eventos mediante contratos explícitos; Notifications no importa repositorios ni entidades Prisma de Appointment, Catalog, Identity o Reviews.
- Mantener inicialmente la API `/api/notifications` y compatibilidad de datos existentes.
- Canales iniciales propuestos: in-app y email transaccional. Push/SMS quedan fuera hasta decisión propia.
- Los eventos de negocio pueden generar notificaciones in-app; preferencias de email no silencian la bandeja in-app.

## Misiones

| Orden | Plano | Resultado |
|---|---|---|
| 0 | [Decisiones](01-DECISIONES.md) | Aprobar eventos, audiencia, tenant, canales, reintentos, retención y compatibilidad |
| 1 | [Modelo y consumo de eventos](02-MODELO-Y-CONSUMO.md) | Portar consumo al owner Notifications y persistir de forma idempotente |
| 2 | [Canales y entrega](03-CANALES-Y-ENTREGA.md) | Separar creación, entrega, preferencias y retry por canal |
| 3 | [Contrato HTTP](04-CONTRATO-HTTP.md) | Preservar rutas y garantizar ownership/paginación |
| 4 | [Integración y cierre](05-INTEGRACION-CIERRE.md) | Retirar llamadas directas, observar operación y validar recuperación |

## Dependencias

Misión 0 bloquea 1–4. Misión 1 precede 2 y 4; Misión 2 precede 4; Misión 3 puede ejecutarse tras Misión 0, pero su cutover debe coordinarse con Misión 4.

## Puerta de aprobación

Registrar owner, fecha, decisión y evidencia para D8-1–D8-10 en [01-DECISIONES.md](01-DECISIONES.md). Las decisiones abiertas de proveedor/consentimiento, audience tenant y retención impiden implementar los aspectos correspondientes; no resolverlas con defaults silenciosos. La aprobación de diseño no equivale a migración, despliegue o entrega de email ya realizada.

## Cierre

Exigir pruebas de idempotencia/concurrencia, aislamiento usuario/tenant, integración con Redis/PostgreSQL, compatibilidad HTTP, recuperación tras crash, typecheck, build y revisión independiente.
