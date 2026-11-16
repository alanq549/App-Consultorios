# Misión 4 — Cálculo de disponibilidad

## Estado

**`P2 CORREGIDO / PENDIENTE DE RE-REVISIÓN INDEPENDIENTE` — 2026-11-15.** El cálculo de slots se separó de la reserva y vive en el contexto Scheduling (`domain/slot-policy.ts` + `application/use-cases/get-availability.use-case.ts`), con puertos explícitos hacia Catalog, Profiles y Appointments. La política D0-7 (incremento 15 min, buffers 0, lead time 0, estados no-`CANCELLED` ocupan, duración completa) y la semántica temporal D0-1/D0-8 (instantes reales, límites DST) están implementadas y cubiertas por pruebas. La revisión independiente detectó un **P2** —la reserva de invitado no exigía alineación al slot— que quedó corregido (ver Evidencia). Falta la re-revisión formal.

## Objetivo

Separar el cálculo de slots de la reserva y asegurar que usa la misma agenda, zona, duración y criterios de ocupación.

## Archivos a crear/tocar

- Crear query/use case `GetAvailability` y política de slots bajo `src/modules/scheduling/`.
- Migrar `AppointmentsController.availability`, `AppointmentService.getAvailability` y `availability.util.ts` a consumidores/contratos explícitos.
- Consultar ofertas vía `CatalogReader` y citas vía contrato de Appointments conforme a ownership aprobado.
- Implementar la política de slots registrada y aprobada en Misión 0: incremento/alineación, buffers, anticipación mínima/máxima, estados ocupantes y tratamiento de slots parciales.
- Mantener DTO/ruta existente o versionar contrato; probar tests HTTP para actor público/guest.

## Límites

- Disponibilidad es una proyección informativa, no una reserva ni garantía de persistencia.
- Tomar fecha civil, zona, `dayOfWeek`, DST y duración únicamente de decisiones aprobadas.
- Aplicar D0-7: incremento 15 min desde inicio del bloque, buffers 0, lead time configurado 0 min sin ofrecer pasado ni inicio `<= ahora` hoy, sin máximo de anticipación, estados no-CANCELLED ocupan y duración completa (sin slots parciales). Cualquier cambio requiere aprobación y versionado/documentación.
- Aplicar D0-1/D0-8 para construir fecha/hora local e instantes; ignorar/rechazar inicios DST inexistentes o ambiguos, no ofrecer el bloque ese día si un límite no es representable y calcular fin como duración transcurrida.
- Las reservas y cambios de cita comparan `startsAt/endsAt`; disponibilidad entrega la hora local y el instante asociado, sin crear una reserva.
- La reserva debe revalidar con la misma política determinante que usó el cálculo de disponibilidad, dentro de su transacción.
- Fallo o ausencia de tenant/afiliación se maneja explícitamente sin fallback.

## Aceptación

- Lista de slots coincide con el CRUD y la validación transaccional de reserva.
- Pruebas fijan incremento, buffers, anticipación, estados ocupantes, duración parcial y slots pasados para hoy.
- Domingo, extremos de día, DST, citas existentes y diferentes duraciones cubiertos.
- La disponibilidad de tenant A no revela horario/ofertas no visibles en tenant B.
- Prueba demuestra que un slot mostrado puede dejar de estar libre y la reserva revalida atómicamente.

## Evidencia de implementación

**Implementación:** 2026-11-15. **Pendiente de revisión independiente.**

### Contexto Scheduling (`src/modules/scheduling/`)

- `domain/slot-policy.ts` — política **pura** `generateAvailabilitySlots`: recibe los bloques del día, las citas ocupantes (intervalos autoritativos) y la duración de la oferta, más dos resolutores inyectados (`resolveInstant`, `localMinuteOf`) para no acoplarse a la zona del proceso. Itera **todo** inicio candidato (paso de 15 min) y decide sobre **instantes reales**: el intervalo completo `inicio → inicio + duración` debe quedar dentro de los límites reales del bloque (`withinBlock`) y no solaparse por instantes con ninguna cita (D0-4/D0-7/D0-8). El fin reportado (`endMin`) es el **minuto local real** del fin.
- `domain/scheduling-errors.ts` — errores de dominio `AvailabilityTimeZoneUnavailableError` (sin zona configurada, D0-1) y `AvailabilityUnresolvedAppointmentError` (cita no datable, fail-closed P2).
- `application/ports/professional-time-zone-reader.port.ts` — puerto `ProfessionalTimeZoneReader.findTimeZone(profileId)`; la zona pertenece a Profiles y Scheduling la consume sin acoplarse a su infraestructura.
- `application/ports/active-appointment-reader.port.ts` — se añadió `listOccupiedByProfileWindow(profileId, from, to)`: citas **no `CANCELLED`** (D0-7) cuya fecha civil cae en `[from, to]` (±1 día, P1), incluidas las filas no datables para fallar cerrado (P2).
- `application/use-cases/get-availability.use-case.ts` — orquestador `GetAvailabilityUseCase` (contrato `AvailabilityQuery`):
  1. verifica la visibilidad por tenant vía `CatalogReader.getBookableService(serviceId, professionalId, tenantId)`; `null` → `null` → **404 uniforme**;
  2. resuelve la zona del profesional; sin zona → `AvailabilityTimeZoneUnavailableError` (**409**);
  3. día ya concluido (`civilKey < todayKey` en la zona) → `[]`;
  4. filtra los bloques por día ISO y lee las citas ocupantes en la ventana ±1 día;
  5. mapea cada cita con `tryAppointmentInstants`; si no puede datarse → `AvailabilityUnresolvedAppointmentError` (**409**);
  6. genera los slots con la política pura;
  7. si es "hoy", descarta los inicios `<= ahora` (D0-7).
- `infrastructure/prisma/prisma-professional-time-zone-reader.ts` — adaptador Prisma de la zona IANA.
- `infrastructure/prisma/prisma-active-appointment-reader.ts` — implementación del nuevo método de ocupación.
- `http/schedule-error-mapper.ts` — `AvailabilityTimeZoneUnavailableError` y `AvailabilityUnresolvedAppointmentError` se traducen a **409**.
- `index.ts` — la frontera pública expone el puerto de zona, la política pura, el caso de uso, los tipos y los nuevos errores.

### Consumidores

- `src/modules/appointments/appointments.service.ts` — `getAvailability` **delega** en el contrato `AvailabilityQuery` inyectado (`AppointmentServiceDependencies.availability`); ya no calcula slots ni conoce Prisma para la proyección.
- `src/modules/appointments/appointments.controller.ts` — traduce los errores de dominio de Scheduling con `mapScheduleErrorToHttp` (404 uniforme con `null`, 409 de zona/irresoluble); el contrato HTTP de `GET /api/appointments/availability` se conserva.
- `src/modules/appointments/availability.util.ts` — **eliminado** (migrado a `slot-policy.ts`).
- `src/app.wiring.ts` — ensambla `GetAvailabilityUseCase` con `PrismaCatalogReader`, `PrismaProfessionalTimeZoneReader`, `PrismaScheduleReader` y `PrismaActiveAppointmentReader`.

### Pruebas

- `tests/scheduling/slot-policy.unit.test.ts` — 7 pruebas de la política pura (UTC, sin DST): incremento/alineación de 15 min desde el inicio del bloque, duración completa (sin slots parciales), buffers 0 (inicio adyacente al fin de una cita y descarte de solapados), distintas duraciones, extremos del día (bloque 00:00–24:00, `endMin` 0 al cruzar medianoche), concatenación de bloques y bloque más corto que la duración.
- `tests/scheduling/get-availability.unit.test.ts` — 9 pruebas del caso de uso con dobles de puertos y reloj inyectable: 404 uniforme por oferta no reservable en el tenant, fallo explícito sin zona (D0-1), filtro por día ISO (domingo = 7), día concluido → `[]`, exclusión de inicios ya transcurridos "hoy" (incluido `== ahora`), ventana de citas de ±1 día, ocupación por instantes reales, uso de `durationMin` de la oferta y fallo cerrado ante cita no datable (P2).
- `tests/scheduling/availability.http.test.ts` — 7 pruebas HTTP con DB real (base pública, fecha civil `UTC`): alineación de 15 min y duración completa, efecto de la duración de la oferta, ocupación por cita activa y liberación al cancelarla (D0-7), exclusión de inicios pasados para "hoy", **revalidación atómica** (un slot mostrado deja de estar libre tras reservarlo y la segunda reserva del mismo inicio responde 409, con una sola cita persistida), y las dos de la corrección P2 (inicio de invitado no alineado → 409 sin persistir, con control positivo del inicio alineado; inicio no entero → 400).
- Cobertura complementaria ya existente: DST puro (`tests/scheduling/availability-dst.unit.test.ts`, 4) y DST HTTP (`tests/appointments/appointment-dst.http.test.ts`, 3), aislamiento por tenant/oficio de la superficie de disponibilidad y 409 por cita irresoluble (`tests/appointments/appointments-tenancy.http.test.ts`).

### Corrección P2 (revisión independiente, 2026-11-15)

**Hallazgo:** `CreateGuestAppointmentSchema` admitía `startMin` **no entero** y **sin alineación**; la validación de dominio solo comprobaba que el intervalo cupiera en el bloque. Una reserva de invitado podía entrar, p. ej., a las 09:31 aunque la disponibilidad no ofreciera ese inicio.

**Corrección:**

- `domain/slot-policy.ts` — nueva función pura `isBlockAlignedStart(blockStartMin, startMin)` que fija la regla de alineación **anclada al inicio del bloque** (paso de 15 min), exactamente la convención que usa `generateAvailabilitySlots`. Se exporta por la frontera de Scheduling (D0-4: Scheduling es dueño de la política de slots).
- `appointments.service.ts` — `validateSchedule` recibe ahora `startMin` y exige, además del encaje en los límites reales, `isBlockAlignedStart(schedule.startMin, startMin)`. La regla vive en la **validación de dominio** (409 "Fuera de horario"), de modo que ninguna ruta de reserva —incluida la de invitado— acepta un inicio que la disponibilidad no ofrece.
- `appointments.dto.ts` — `CreateGuestAppointmentSchema.startMin` pasa a `z.number().int()` (un inicio fraccionario es 400 en el contrato de entrada).

### Comandos y resultados

- `npx tsc --noEmit` → exit 0.
- `npx vitest run` → **692/692** pruebas en **84 archivos**. Desglose: Misión 3 cerró en 656; Misión 4 aportó 21 pruebas (677 en 82 archivos); Misión 5 aportó 11 (688 en 84); la corrección P2 aportó 4 (2 unit de alineación + 2 HTTP de invitado).

