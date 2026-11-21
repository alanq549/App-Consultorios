# Misión 6 — Lecturas y contrato

## Estado

**`CLOSED / CODE REVIEW APPROVED` (2026-11-20).** El reviewer aprobó la separación temporal entre historial y próximas citas, el cursor HMAC con soporte de claves históricas y la omisión limitada de citas demo no reservables. La validación ejecutada y reportada se conserva abajo. Misión 7 puede avanzar y requiere su propio code review antes de cierre.

## Evidencia de implementación y validación reportada

- Se añadieron los casos de uso `GetAppointmentHistory` y `GetUpcomingAppointments`, el repositorio Prisma de lecturas y los endpoints paginados `/v2/history` y `/v2/upcoming`. Las rutas legacy conservan respuesta array y ahora usan los casos de uso; su lógica previa de filtrado en memoria fue retirada.
- Las páginas usan keyset SQL por `(startsAt,id)`, calculan hasta `limit + 1`, derivan el alcance de perfiles del usuario autenticado, excluyen guests de clientes y mantienen el acceso del profesional dueño aunque retire su afiliación. Las filas legacy sin instantes resolubles se excluyen. Historia contiene citas pasadas y estados terminales (`CANCELLED`/`COMPLETED`); próximas contiene solo citas futuras activas (`PENDING`/`CONFIRMED`), evitando que una reserva futura activa aparezca en ambas.
- La proyección usa snapshots en filas `VERIFIED`, marca servicios actuales como `CURRENT_REFERENCE` en filas legacy y omite contacto/email de la otra parte; guest queda visible al profesional dueño sin exponer su email.
- El frontend consulta las rutas v2 y acumula páginas para mantener el array esperado por las pantallas actuales.
- Validación observada el 2026-11-20: backend build aprobado; frontend `tsc -b` y `vite build` aprobados (Vite avisa que el chunk principal supera 500 kB); 13 pruebas M6 aprobadas, incluyendo PostgreSQL Neon test real, autorización HTTP, límites, cursor firmado/tamper y rotación de clave, frontera temporal, empate de instantes, inserción durante paginación, aislamiento de guest/miembro del tenant, retiro de afiliación, datos snapshot y salto DST. La integración HTTP de tenancy pasó 23/23 y la integración seed 4/4. Suite backend global: 105 archivos aprobados, 6 omitidos; 792 pruebas aprobadas, 26 omitidas con suites PostgreSQL explícitamente deshabilitadas.
- Veredicto independiente de code review recibido el 2026-11-20: APPROVED, sin hallazgos bloqueantes.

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
- Orden estable: `/v2/upcoming` por `(startsAt ASC,id ASC)` y `/v2/history` por `(startsAt DESC,id DESC)`; cursor opaco, versionado y firmado con HMAC representa la última tupla y la dirección. La firma identifica la versión de clave y acepta claves históricas del keyring mientras estén configuradas. Keyset pagination compara la tupla en SQL, siempre añade scope del actor/tenant derivado del token y nunca confía en filtros de propietario incluidos en cursor/body. `limit` o cursor inválido → `400`; ausencia de siguiente página → `nextCursor: null`.
- Añadir `snapshotStatus` y `currency` aditivamente; marcar datos actuales como `currentReference` en `LEGACY_UNVERIFIED`, no presentarlos como cobro histórico ni habilitar recibo.
- No exponer email/PII del otro participante salvo regla de audiencia aprobada.

## Aceptación

- Pruebas de aislamiento cliente/profesional/tenant/guest y campos visibles por audiencia.
- Contratos HTTP mantienen compatibilidad o registran cambio versionado con consumidor actualizado.
- Pruebas de paginación cubren empates en `startsAt`, cursor alterado/malformado, límites 1/25/100/101, estabilidad durante inserciones y aislamiento de scopes entre páginas.
- Orden y límites temporales usan instantes Fase 6; cubrir zona DST y fecha civil.
