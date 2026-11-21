# Fase 7 — Plan de obra: Appointments

## Propósito y estado

Convertir `Appointment` en un contexto con reglas propias, datos históricos estables y un ciclo de vida explícito.

- **`CLOSED / APPROVED` (2026-11-21)**. Misión 0 está `CLOSED / APPROVED` (2026-11-18). Misión 1 está `CLOSED / VALIDACIÓN COMPLETA` (2026-11-19): PostgreSQL pasó 7/7 integraciones; Redis Upstash de test pasó PING y Lua; suite backend pasó 756 pruebas y build pasó. Misión 2 está `CLOSED / CODE REVIEW APPROVED` (2026-11-19); la validación operativa de seed permanece pendiente porque la configuración local no supera la guarda, sin bloquear el code review. Misión 3 está `CLOSED / CODE REVIEW APPROVED` (2026-11-19): migraciones desplegadas en Neon `appointments_test`; cinco integraciones de pago/auditoría, tres de lifecycle/worker, dos HTTP, nueve unitarias y build pasaron. Misión 4 está `CLOSED / CODE REVIEW APPROVED` (2026-11-20): UoW y locks compartidos, Scheduling transaccional, outbox atómico y 36 pruebas relevantes en 7 archivos pasaron; build pasó. Misión 5 está `CLOSED / CODE REVIEW APPROVED` (2026-11-20), según veredicto del reviewer sin hallazgos bloqueantes. Misión 6 está `CLOSED / CODE REVIEW APPROVED` (2026-11-20): el reviewer aprobó historia/próximas sin duplicados, cursor HMAC con rotación, y manejo acotado del seed demo no reservable. Queda como evidencia reportada la validación backend/frontend y las integraciones detalladas en `07-LECTURAS-Y-CONTRATO.md`. Misión 7 está `CLOSED / CODE REVIEW APPROVED` (2026-11-21): el reviewer aprobó el retiro del monolito, el desacoplamiento de Reviews mediante el contrato `AppointmentReviewEligibilityPort`, la selección explícita estricta contra fugas de datos privados, y las 16 pruebas HTTP de integración y 3 de arquitectura. Fase 7 queda cerrada y lista para la siguiente fase.
- Fase 5 (Catalog) y Fase 6 (Scheduling) están `CLOSED / APPROVED`.
- No modificar código, schema ni migraciones antes de aprobar las decisiones D0.

## Contexto y límite

- Owner: `src/modules/appointments/`; raíz de agregado propuesta: `Appointment`.
- `GuestClient` y las reglas de su identidad/retención requieren decisión D0.
- Appointment conserva referencias a Catalog/Profiles, pero no importa sus repositorios Prisma.
- Scheduling es dueño de disponibilidad; Appointments es dueño de reservar y del ciclo de vida.

## Misiones

| Orden | Plano | Resultado |
|---|---|---|
| 0 | [Decisiones de diseño](01-DECISIONES.md) | Aprobar participante, snapshots, estados, permisos, pagos y eventos |
| 1 | [Participante y guest](02-PARTICIPANTE-GUEST.md) | Garantizar cliente XOR guest y resolver identidad/retención |
| 2 | [Snapshots históricos](03-SNAPSHOTS-HISTORICOS.md) | Preservar el contexto comercial y temporal de cada cita |
| 3 | [Lifecycle y políticas](04-LIFECYCLE-POLITICAS.md) | Formalizar transiciones, cancelación y semántica de pago |
| 4 | [Creación y reserva](05-CREACION-Y-RESERVA.md) | Migrar creación a casos de uso con puertos y transacción |
| 5 | [Transiciones y eventos](06-TRANSICIONES-Y-EVENTOS.md) | Migrar comandos, worker y publicación de eventos |
| 6 | [Lecturas y contrato](07-LECTURAS-Y-CONTRATO.md) | Separar queries y proyectar DTOs desde snapshots |
| 7 | [Integración y cierre](08-INTEGRACION-CIERRE.md) | Retirar el servicio monolítico y validar migración/contratos |

## Dependencias

Misión 0 es prerequisito de 1–7 y está cerrada. Misión 1 precede 2–6 porque fija participante/actor; Misión 2 precede 4, 6 y 7; Misión 3 precede 5–7; Misión 4 precede 5–7; Misión 5 precede 6–7. La Misión 7 depende de todas.

## Puerta de aprobación y puertas de implementación

El registro D0-1–D0-12 está aprobado; la implementación debe seguir estas decisiones y sus criterios de aceptación. Los P1 dejan de ser bloqueos de diseño para Misión 1, pero siguen siendo condiciones de salida de las misiones que implementan esas garantías. Los P2 son puertas de entrada a las misiones que los consumen:

| Prioridad | Trabajo aprobado | Condición de salida de la misión indicada |
|---|---|---|
| P1 | XOR, clasificación/backfill de filas inválidas y borrado de participantes | Misión 1 genera y revisa preflight/mappings; no aplica la migración si hay filas sin disposición; termina con CHECK validado y FKs `RESTRICT`. |
| P1 | Auditoría de transiciones de pago | Misión 3 persiste auditoría append-only, actor/motivo, concurrencia y acceso aprobado en la misma transacción del cambio. |
| P1 | Retención guest y legal hold | Misión 1 implementa elegibilidad/lease/job, permiso de HOLD/RELEASE, auditoría y pruebas de carreras. |
| P2 | Citas demo del seed y snapshots | Misión 2 crea snapshots/origen demo para filas nuevas y conserva sin promover las citas preexistentes reutilizadas. |
| P2 | Contrato operativo del outbox | Misión 5 implementa lease, orden ordinal, presupuesto por generación, redrive, retención, alertas y bloqueo DLQ aprobados. |

El registro formal, owner, fecha, decisiones y evidencia están en [01-DECISIONES.md](01-DECISIONES.md).

## Reglas hexagonales + DDD

- `domain/`: agregado, value objects, invariantes y política de transiciones; sin Express, Prisma ni otros contextos.
- `application/`: casos de uso y contratos/puertos (`AppointmentRepository`, `AppointmentUnitOfWork`, `ReservationLockPort`, `IdempotencyRepository`, `CatalogReader`, Scheduling, `EventPublisher`).
- `infrastructure/`: adaptadores Prisma que implementan los puertos de aplicación, runner SQL y persistencia/outbox.
- `http/`: controllers delgados, validación de entrada y DTOs; ensamblaje únicamente en `app.wiring.ts`.
- No compartir entidades/repositorios entre contextos; pasar IDs y contratos tipados.
- Casos de uso dependen solo de puertos de `application/`; transacción/locks/idempotencia concretos se enlazan desde `app.wiring.ts`.

## Cierre

Exigir decisiones aprobadas, migración auditable, invariantes DB, pruebas de dominio/DB/HTTP, typecheck, build y revisión independiente. No incluir integración con pasarela de pago sin decisión de alcance.
