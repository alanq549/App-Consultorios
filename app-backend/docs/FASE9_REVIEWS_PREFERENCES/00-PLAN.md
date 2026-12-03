# Fase 9 — Plan de obra: Reviews y Preferences

## Propósito y estado

Migrar reseñas y preferencias a límites de módulo explícitos dentro del monolito modular, aplicando DDD pragmático y arquitectura hexagonal. Reviews será dueño del ciclo de vida de `Review`; Preferences será dueño de la configuración personal `CustomConfig`. Ningún módulo accederá directamente a repositorios internos de otro bounded context.

- **`IMPLEMENTADA PARA PORTAFOLIO / CIERRE OPERATIVO Y CUTOVER BLOQUEADOS`** al 2026-12-02, alineado con [04-MIGRACION-PRUEBAS-CIERRE.md](04-MIGRACION-PRUEBAS-CIERRE.md).
- Deuda aceptada para el portafolio: validar la purga de auditoría en una base aislada. La regresión amplia, revisión independiente y aprobación cualificada de Legal/Privacidad siguen pendientes; esto no equivale a cierre operativo ni autoriza cutover.
- El worker de purga permanece deshabilitado. Usar solo datos sintéticos hasta completar las puertas de revisión. No volver a usar Neon o Render antes de rotar las credenciales expuestas.
- Fase 8 tiene implementación de código completada, pero despliegue/observación en Render sigue pendiente. Fase 9 consume sus contratos disponibles y no presupone que el despliegue operativo esté hecho.

## Baseline previo a la implementación

- `src/modules/reviews/` contiene rutas, controller, DTO y un `ReviewsService` estático que accede directamente a Prisma.
- `Review` tiene una reseña única por cita. La creación valida elegibilidad mediante `AppointmentReviewEligibilityPort`, pero persiste Review, actualiza `ProfessionalProfile.ratingAvg/ratingCount` y publica notificación desde una única transacción.
- `AppointmentReviewEligibilityPort` ya es propiedad de Appointments. Su responsabilidad de elegibilidad/participación se conserva; el acceso a reseñas y su presentación debe migrar a Reviews.
- Las lecturas de reseñas deben revalidar ownership y scope tenant. La salida pública actual incluye datos de cliente y puede consultar reviews sin filtrar por el snapshot tenant de Appointment.
- `src/modules/config/` es el nombre legacy. `CustomConfig` tiene `userId` único, preferencias visuales y un `Json?` libre; el DTO admite `z.any()`. El modelo actual demuestra alcance personal, no configuración de consultorio.
- El onboarding crea `CustomConfig`. El contrato de inicialización debe respetar [ADR_REGISTRATION_ONBOARDING.md](../ADR_REGISTRATION_ONBOARDING.md), evitando crear una dependencia de dominio Identity -> Preferences o romper atomicidad sin decisión explícita.

## Objetivos arquitectónicos

- Módulos `reviews` y `preferences` con capas `domain`, `application`, `infrastructure` y `http/presentation`.
- Dominio y casos de uso sin imports de Express, Prisma ni modelos de persistencia.
- Controllers validan transporte, obtienen el actor autenticado y delegan a casos de uso; no contienen autorización de recursos ni acceso a datos.
- Repositorios/puertos expresan operaciones de agregado y consultas requeridas por el caso de uso; adaptadores Prisma y wiring quedan en infraestructura/composition root.
- Interacciones entre contextos mediante ports, eventos versionados y coordinadores explícitos. Las relaciones Prisma existentes no amplían por sí solas el agregado.
- Preservar rutas/DTOs existentes durante una migración compatible; añadir cambios de contrato solo si D9 los aprueba.

## Alcance y evidencia de implementación

| Orden | Plano | Alcance / evidencia |
|---|---|---|
| 0 | [Decisiones](01-DECISIONES.md) | D9-1..D9-12 aprobadas; la evidencia y límites operativos están registrados en `01-DECISIONES.md` y `04-MIGRACION-PRUEBAS-CIERRE.md` |
| 1 | [Reviews](02-REVIEWS-ARQUITECTURA.md) | Ownership/tenant, visibilidad, moderación, outbox versionado y proyección de rating; el corte local está implementado para portafolio |
| 2 | [Preferences](03-PREFERENCES-ARQUITECTURA.md) | Preferencias personales, provisioning, backfill auditable y compatibilidad conservadora; `CustomConfig` se conserva |
| 3 | [Migración, pruebas y cierre](04-MIGRACION-PRUEBAS-CIERRE.md) | Migraciones/pruebas locales y gaps de purga, regresión, revisión independiente y cutover |

## Dependencias y bloqueos

- Misión 0 está aprobada; el avance implementado y sus validaciones/deudas están registrados en `04-MIGRACION-PRUEBAS-CIERRE.md`. La implementación local no autoriza cutover.
- Misión 1 depende del contrato ya implementado `AppointmentReviewEligibilityPort`; no reimplementa reglas de cita en Reviews.
- La proyección de rating usa outbox durable de Reviews y consumidor idempotente en Profiles; la evidencia y límites de validación constan en `04-MIGRACION-PRUEBAS-CIERRE.md`.
- Preferences usa el contrato de provisioning de onboarding definido por ADR y conserva `CustomConfig`; no se debe retirar la compatibilidad legacy como parte de un rollback no reconciliado.
- Los módulos están implementados para portafolio; el cierre operativo espera las verificaciones y gates pendientes, no una nueva aprobación de Mission 0.
- El cutover de Review events hacia Notifications debe coordinarse con el rollout pendiente de Fase 8. No duplicar notificaciones legacy y nuevas durante el periodo de compatibilidad.

## Puerta de aprobación

Fase 9 está implementada para portafolio, pero no está lista para cutover. La purga no está verificada y el worker debe permanecer deshabilitado. El despliegue requiere regresión amplia, revisión independiente, coordinación con Fase 8, revisión cualificada de Legal/Privacidad y rotación de credenciales antes de volver a usar Neon o Render.

## Avance — proyección versionada de rating

- La creación de Review persiste `aggregateVersion = 1` y un `ReviewStateChanged` en el outbox de Reviews dentro de la misma transacción. El evento solo contiene referencias, estado de publicación, versión y rating efectivo.
- Profiles consume el outbox y guarda `lastAppliedVersion/effectiveRating` por `reviewId`. Bajo bloqueo de la fila de `ProfessionalProfile`, retira el rating aplicado previamente y aplica el nuevo junto con el cambio de conteo. Duplicados y versiones anteriores son no-op; la actualización de la proyección y el estado procesado del evento son transaccionales.
- La primera migración que reconcilia ratings (`20261202110000`) ya está transaccional y toma `SHARE` sobre `Review` antes de `EXCLUSIVE` sobre `ProfessionalProfile`; no depende de una migración posterior para estar protegida. Las migraciones de reseed siguientes conservan el mismo orden.
- El reseed canónico recalcula `ratingAvg/ratingCount` desde Reviews y vuelve a sembrar los cursores dentro de una transacción. Reseñas legacy sin tenant snapshot quedan fuera del agregado público conforme a D9-3.
- Fallos del consumidor usan equal jitter exponencial (1 segundo a 1 hora), hasta 8 intentos por generación. Después pasan a `DEAD`; administración puede listar hasta 100 eventos y reintentar hasta 3 veces con motivo requerido y auditoría append-only.
- Worker local: `npm run dev:profiles-reviews-worker`. El servicio/worker de producción aún debe desplegarse antes del cutover; el código local no implica activación operativa.
- Moderación privilegiada añadida: corrección, takedown y restore requieren admin, motivo, lock por Review, auditoría append-only, incremento de `aggregateVersion` y evento compensatorio en la misma transacción. Publicación inmediata permanece como decisión aprobada.
- Lecturas públicas/por cita/lote de Review pasan por `PrismaReviewsRepository` propiedad de Reviews; Appointments conserva solo elegibilidad y participación, sin consultar ni proyectar reseñas.
- Preferences v1 añadido con defaults ES/LIGHT/SIDEBAR y allowlist vacía estricta. `/api/config/me` se conserva como fachada y `/users/me` lee el agregado Preferences. Provisioning de onboarding se realiza dentro de su `TransactionContext` de registro.
- Migración `20261202130000_fase9_preferences_moderation` preserva el origen en `PreferencesBackfillAudit`, materializa UI config, no activa claves legacy desconocidas y traslada `false` a opt-outs de email opcional. `true` no se convierte en consentimiento.
- Build TypeScript y `prisma validate` aprobados. No fue posible consultar/aplicar la migración en `appointments_test`: el Prisma schema engine falló sin detalle. No se ejecutaron pruebas runtime de moderación, migración o HTTP en este corte.
- Validación del corte: build TypeScript aprobado; la secuencia completa de **27 migraciones** se aplicó desde cero en `codex_reviews_migration_test_20261202` y `tests/reviews/reviews-tenancy.http.test.ts` pasó **19/19** contra esa base nueva.
- La prueba incluye dos consumidores concurrentes para reseñas del mismo profesional, actualización de versiones 3→2, retry duplicado, redrive admin auditado, un writer legacy que inserta y luego actualiza Profile durante el reseed, y una creación nueva bloqueada hasta el commit.
- El corte local de moderación y Preferences está implementado, pero la migración/backfill y pruebas de integración de este corte siguen pendientes de validación runtime; no se ha retirado físicamente `CustomConfig` ni realizado el cutover HTTP.

## Cierre

La fase se considerará cerrada solo cuando los límites estén aplicados, las rutas y datos legacy estén reconciliados, exista autorización por actor/tenant demostrada con pruebas negativas, los eventos/proyecciones se puedan recuperar tras crash y se hayan ejecutado typecheck, tests dirigidos, suite pertinente y build. El despliegue gradual/observación se registra aparte y no se presume por pasar pruebas locales. El despliegue productivo sigue bloqueado por la coordinación pendiente de Fase 8.
