# Fase 10 — Plan de obra: Endurecimiento SaaS

## Propósito y estado

Definir controles operativos y de aislamiento para el monolito modular multi-tenant, preservando ownership por bounded context y arquitectura hexagonal. La fase refuerza el comportamiento entre módulos y procesos; no crea un nuevo bounded context de infraestructura ni convierte las relaciones Prisma en límites de dominio.

**Estado: `IMPLEMENTACIÓN Y VALIDACIÓN TÉCNICA COMPLETADAS; REVISIÓN INDEPENDIENTE FINAL PENDIENTE` (2026-12-03).** El owner aprobó D10-1..D10-12 y autorizó usar/resetear las bases del proyecto para validaciones sintéticas. Evidencia de Misión 1 en [02-AISLAMIENTO-Y-WORKERS.md](02-AISLAMIENTO-Y-WORKERS.md), Misión 2 en [03-DATOS-AUDITORIA-STORAGE.md](03-DATOS-AUDITORIA-STORAGE.md), y Misión 3 en [04-OPERACION-Y-RECUPERACION.md](04-OPERACION-Y-RECUPERACION.md). Se verificaron 32 migraciones, 16 integraciones dirigidas, rol temporal de privilegios mínimos y reconstrucción sintética en `appointments_test`. No hay rotación pendiente por exposición en esta conversación. Antes del deploy queda revisión independiente; después del deploy, smoke tests y observación.

## Estados del servicio

- **Desarrollo local:** ejecución y pruebas en el equipo del desarrollador; puede usar fixtures locales sintéticos.
- **Deploy de portafolio:** app publicada en Neon/Render con datos sintéticos. No es operación comercial, pero sí un servicio real expuesto y requiere controles técnicos de deploy: migraciones verificadas, roles mínimos, Redis/workers operativos, restauración probada y revisión de seguridad. El owner acepta filesystem efímero en Render y volver a cargar archivos sintéticos; no contratará un disk de pago.
- **Producción comercial:** servicio con pacientes, datos reales o actividad comercial. Además de los controles técnicos del deploy de portafolio, requiere gates propios legales, de privacidad, retención y operación.

El owner autorizó expresamente usar/resetear las bases del proyecto para validar el deploy de portafolio. Aclaró que no compartió valores de credenciales ni los subió a Git; no hay gate de rotación por una exposición no ocurrida. Fase 9 mantiene un gate separado: el worker de purga sigue deshabilitado y no se activa automáticamente al completar el deploy de portafolio.

## Base arquitectónica

- Monolito modular con bounded contexts; dominio y aplicación no importan Express, Prisma, SDKs de storage ni clientes de infraestructura.
- Cada módulo conserva autoridad sobre sus agregados y expone ports/eventos/read models explícitos; no se permiten escrituras cruzadas a tablas de otro contexto como atajo.
- Reutilizar las decisiones de Tenancy de Fase 3: `TenantMembership` activa habilita operar en el tenant; `ProfessionalTenantAffiliation` expresa afiliación profesional y no sustituye membership. Un rol global `ADMIN` no demuestra membership ni ownership de un recurso.
- Reutilizar `StoragePort` de Profiles y el outbox de Fase 8 donde el contrato vigente aplique; no duplicar infraestructura antes de inventariar propietarios y consumidores.
- Los permisos se evalúan en cada caso de uso y consulta, no solo en middleware HTTP. Los procesos asíncronos reciben contexto explícito y verificable.

## Objetivos

1. Prevenir lecturas y escrituras cross-tenant por rutas HTTP, jobs, archivos y herramientas administrativas.
2. Recuperar trabajo durable tras crash sin duplicar efectos observables ni perder contexto tenant.
3. Hacer explícitas las políticas de auditoría, retención, holds, cuotas, telemetría y recuperación.
4. Probar migraciones, rollback y restauración en entornos aislados antes de cambiar una app publicada a otra versión o base; el cutover de Fase 9 conserva sus gates propios.

## Misiones propuestas

| Orden | Plano | Resultado |
|---|---|---|
| 0 | [Decisiones](01-DECISIONES.md) | Aprobar semántica, owners, límites operativos y gates |
| 1 | [Aislamiento y workers](02-AISLAMIENTO-Y-WORKERS.md) | Contexto tenant explícito, autorización de recursos y ejecución durable |
| 2 | [Datos, auditoría y storage](03-DATOS-AUDITORIA-STORAGE.md) | Ownership de objetos, política de retención y auditoría verificable |
| 3 | [Operación y recuperación](04-OPERACION-Y-RECUPERACION.md) | Límites por plan, observabilidad, backups, restore y despliegue |
| 4 | [Pruebas y cierre](05-PRUEBAS-Y-CIERRE.md) | Evidencia automatizada, revisión independiente y gates del deploy de portafolio |

Las misiones 1–3 pueden diseñarse en paralelo. La implementación de cada misión requiere aprobación explícita, con owner y fecha, únicamente de las decisiones D10 aplicables a esa misión, además de su revisión técnica y plan de validación. Una decisión pendiente no bloquea trabajo independiente que no la requiera. Las decisiones compartidas sí bloquean todas las misiones que dependan de ellas. Integración y cierre requieren evidencia de las misiones y gates de deploy por separado. La autorización de una misión no aprueba el deploy de portafolio ni el cutover/worker de purga de Fase 9.

## Fuera de alcance

- Implementar pagos, splits, payouts, liquidaciones o un ledger contable.
- Rediseñar autenticación, afiliaciones, membership o roles ya decididos en fases anteriores.
- Añadir RLS global, un servicio separado de jobs, un nuevo event bus o un Shared Kernel de infraestructura sin ADR específico.
- Elegir plazos legales de conservación o afirmar cumplimiento normativo. Legal/Privacidad debe aprobar las políticas aplicables.
- Habilitar la purga de Fase 9 antes de verificarla en una base aislada y completar los gates propios de Fase 9.
- Ejecutar integraciones solo contra los destinos aislados configurados para pruebas.

## Dependencias y bloqueos

- Fase 3 para el significado de tenant y membership; Fase 4 para el `StoragePort`; Fase 8 para el outbox/transport; Fase 9 para sus requisitos específicos de moderación y retención.
- El cierre de Fase 8 en código no equivale a despliegue/observación en Render.
- El trabajo documental y pruebas aisladas de Fase 10 no desbloquean el cutover de Fase 9.
- Cualquier requerimiento sin owner, regla de negocio o evidencia se mantiene explícitamente pendiente; no se resuelve con defaults silenciosos.

## Gate de aprobación

La aprobación se registra por decisión y por misión, no como un único interruptor global:

| Misión | Decisiones mínimas aplicables | Gate de implementación |
|---|---|---|
| 1 — Aislamiento y workers | D10-1..D10-4; D10-9 y D10-11 cuando se cambien observabilidad, rollout o workers; D10-12 cuando el alcance cambie credenciales, identidades o despliegue de workers | Aprobación explícita de las decisiones aplicables, revisión hexagonal, pruebas negativas de aislamiento y estrategia de recuperación |
| 2 — Datos, auditoría y storage | D10-5..D10-7; D10-6 requiere además aprobación cualificada Legal/Privacidad para cualquier política de datos reales | Aprobación explícita de las decisiones aplicables, ownership confirmado y pruebas de acceso/retención/storage |
| 3 — Operación y recuperación | D10-8..D10-12 según alcance; D10-6/D10-7 también si se afecta retención/auditoría | Aprobación explícita de las decisiones aplicables, límites operativos aprobados, runbook y pruebas aisladas de restore/rollback |
| 4 — Integración y cierre | Todas las decisiones D10 pertinentes a los cambios realizados | No cerrar hasta resolver todas las dependencias, revisar evidencia integrada y registrar gates de despliegue por separado |

Una misión puede avanzar con decisiones ajenas a su alcance aún pendientes, pero no puede expandirse a ellas implícitamente. Cualquier cambio de alcance vuelve a requerir la aprobación de las decisiones nuevas que afecte. La aprobación de una misión no aprueba la fase completa, producción comercial, uso de datos reales ni el worker de purga de Fase 9.
