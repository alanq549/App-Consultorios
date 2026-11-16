# Misión 2 — Aplicar ownership global de la agenda

## Estado

**`APROBADA / CLOSED` — 2026-11-15.** Aprobada por el Code Reviewer sin hallazgos bloqueantes. Se atendió la observación no bloqueante (P3): `PrismaScheduleReader` dejó de exportarse desde la frontera pública del contexto y se ensambla por ruta interna, en línea con Catalog. Evidencia de implementación al final del documento.

## Objetivo

Aplicar la decisión aprobada en Fase 3 E y ratificada como D0-3: agenda compartida por `ProfessionalProfile`, visible en un tenant solo con afiliación activa.

## Archivos a crear/tocar

- Crear agregado, contratos y adapters en `src/modules/scheduling/`; adaptar `src/modules/schedule/` como capa de compatibilidad mientras haya consumidores.
- No agregar `tenantId` ni `affiliationId` a `Schedule`. Revisar índices solo si los requiere el contrato global.
- Revisar `src/modules/appointments/` para validar la agenda del mismo profesional y tenant/afiliación de la reserva.
- Revisar middleware `resolvePublicTenantMiddleware`, rutas y resolución de identidad de perfil.
- Añadir tests HTTP de creación, lectura y reserva entre dos tenants/afiliaciones.

## Reglas

- Tenant seleccionado habilita la lectura pública y la reserva según afiliación ACTIVE; no cambia ni clona la agenda.
- Cambios del horario global aplican a nuevas reservas en todas las afiliaciones y deben respetar citas existentes globalmente.
- La zona IANA es propiedad del perfil profesional (D0-1) y se gestiona solo por el flujo dedicado de Profiles D0-9; todas sus afiliaciones interpretan el horario con esa zona.
- Dos citas del mismo profesional en clínicas distintas no pueden solaparse.
- Impedir que un ID de agenda o afiliación de otro profesional/tenant habilite escritura o lectura.

## Aceptación

- La agenda permanece profile-owned y tenant-neutral en persistencia.
- Los endpoints aplican authorization y tenant resolution uniformes, sin fallback.
- Pruebas demuestran misma proyección de horario en dos afiliaciones activas, ocultamiento sin afiliación y bloqueo de solapamiento inter-clínica.
- No se crea backfill de agendas por tenant.

## Evidencia de implementación

**Implementación:** 2026-11-15. Pendiente de revisión independiente.

### Contexto Scheduling (nuevo)

- `src/modules/scheduling/domain/schedule-block.ts` — modelo de lectura `WeeklyScheduleBlock`: la agenda es profile-owned y tenant-neutral (sin `tenantId`/`affiliationId`); constantes ISO/D0-2 y de slot.
- `src/modules/scheduling/application/ports/schedule-reader.port.ts` — puerto `ScheduleReader.listActiveBlocks(profileId)`: lectura **por perfil** (agenda global); el aislamiento por tenant no vive en la consulta.
- `src/modules/scheduling/application/use-cases/get-public-schedule.use-case.ts` — `GetPublicScheduleUseCase`: aplica la regla de visibilidad por afiliación ACTIVE (D0-3) y devuelve `null` sin afiliación; el tenant habilita la lectura, no la altera ni la clona.
- `src/modules/scheduling/infrastructure/prisma/prisma-schedule-reader.ts` — adapter Prisma (`where: { profileId, isActive: true }`).
- `src/modules/scheduling/index.ts` — frontera pública del contexto: expone modelo, puerto y caso de uso; **no** exporta adaptadores de infraestructura (P3), que se ensamblan por ruta interna.

### Capa de compatibilidad

- `src/modules/schedule/schedule.service.ts` — `findByProfessional` delegado a `GetPublicScheduleUseCase` (la regla de visibilidad ya no vive en el servicio legacy). El CRUD permanece legacy hasta la Misión 3.

### Verificación de ownership en Appointments

- `src/modules/appointments/appointments.service.ts` — `validateOverlap` filtra por `professionalProfileId` (agenda **global**), sin `tenantId`/afiliación: dos citas del mismo profesional en clínicas distintas no pueden solaparse. `validateSchedule` y `getAvailability` leen la agenda del mismo `professionalProfileId`; `create`/`createGuest` resuelven la oferta vía `CatalogReader` (tenant+afiliación). Documentado con referencia a D0-3 (sin cambio de comportamiento).

### Pruebas

- `tests/schedules/schedule-tenancy.http.test.ts` — nueva prueba: un profesional con afiliación ACTIVE en dos tenants ve **idéntica** proyección de agenda desde ambos (no se clona ni filtra por tenant); se conservan ocultamiento sin afiliación, 404 uniforme y ausencia de tenant por defecto.
- `tests/scheduling/interclinic-overlap.integration.test.ts` (DB real) — reserva en la clínica A y reserva solapada del mismo profesional en la clínica B (inicios distintos) → la segunda responde **409** y solo persiste una cita.

### Comandos y resultados

- `npx tsc --noEmit` → exit 0.
- `npx vitest run` → **611/611** pruebas en **76 archivos** (Misión 1 cerró en 609; +2 pruebas de esta misión).
