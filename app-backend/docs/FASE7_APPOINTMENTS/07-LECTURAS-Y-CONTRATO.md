# Misión 6 — Lecturas y contrato

## Estado

**`IN PROGRESS` (2026-11-20).** Misión 5 recibió veredicto de code review aprobado y quedó cerrada. Esta misión queda habilitada; no cerrarla ni iniciar Misión 7 hasta completar su aceptación y recibir su propio veredicto de code review.

## Objetivo

Separar consultas de historial/próximas citas de los comandos y proyectar los snapshots aprobados.

## Archivos a crear/tocar

- Queries `GetUpcomingAppointments` y `GetAppointmentHistory` en `appointments/application/`.
- `AppointmentRepository` con filtros tipados/paginación en infraestructura; DTOs explícitos en HTTP.
- Revisar `appointments.controller.ts`, rutas, cliente frontend y seeds.

## Reglas

- Filtrar por `clientProfileId`/`professionalProfileId` derivados del actor; no construir `where: any`.
- Aplicar visibilidad tenant conforme D0-9 también a guest e historial después de cambios de afiliación.
- Usar consultas paginadas en DB para listas grandes; no cargar todo y filtrar fechas/actores en memoria.
- Proyectar servicio, precio, duración, zona e identidad histórica desde snapshots; no desde Catalog/Profile actuales.
- Conservar `/history` y `/upcoming` como arrays con datos existentes; nuevos `/v2/history` y `/v2/upcoming` entregan `{items,nextCursor}` y paginan en DB (default 25, máximo 100).
- Orden estable: `/v2/upcoming` por `(startsAt ASC,id ASC)` y `/v2/history` por `(startsAt DESC,id DESC)`; cursor opaco versionado representa la última tupla y la dirección. Keyset pagination compara la tupla en SQL, siempre añade scope del actor/tenant derivado del token y nunca confía en filtros de propietario incluidos en cursor/body. `limit` inválido → `400`; ausencia de siguiente página → `nextCursor: null`.
- Añadir `snapshotStatus` y `currency` aditivamente; marcar datos actuales como `currentReference` en `LEGACY_UNVERIFIED`, no presentarlos como cobro histórico ni habilitar recibo.
- No exponer email/PII del otro participante salvo regla de audiencia aprobada.

## Aceptación

- Pruebas de aislamiento cliente/profesional/tenant/guest y campos visibles por audiencia.
- Contratos HTTP mantienen compatibilidad o registran cambio versionado con consumidor actualizado.
- Pruebas de paginación cubren empates en `startsAt`, cursor alterado/malformado, límites 1/25/100/101, estabilidad durante inserciones y aislamiento de scopes entre páginas.
- Orden y límites temporales usan instantes Fase 6; cubrir zona DST y fecha civil.
