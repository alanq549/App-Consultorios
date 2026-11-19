# Misión 1 — Participante y guest

## Objetivo

Modelar sin ambigüedad quién participa en cada Appointment y cerrar el ownership de los datos de invitados.

## Archivos a crear/tocar

- `prisma/schema.prisma` y migración aprobada para el invariant participante XOR y las FKs.
- `src/modules/appointments/domain/`: regla del participante y errores de dominio.
- Adaptadores de `infrastructure/` y flujos HTTP autenticado/guest según D0-2.
- Revisar `appointments.routes.ts`, controller, DTOs y `src/seed/client.seed.ts`.
- Añadir limitador distribuido para la ruta pública y tabla/port SQL de idempotencia por tenant/key.
- Añadir `GuestRetention` uno-a-uno con `GuestClient`, eventos append-only de legal hold y job de anonimización según D0-12 aprobado.
- Añadir ports de autorización para capabilities administrativas de retención y enlazarlos desde Identity/composition root; no equiparar `ADMIN` o `OWNER` genéricos a dichas capabilities.

## Reglas

- Cliente autenticado: derivar `clientProfileId` del actor en servidor; nunca aceptar un ID de cliente arbitrario.
- Guest: límite distribuido de ventana móvil 5/15 min y 20/24 h por IP+tenant. Aplicar el contrato aprobado de key, hash, expiración/takeover y respuesta mínima en [01-DECISIONES.md](01-DECISIONES.md).
- Usar `INSERT ... ON CONFLICT DO UPDATE ... WHERE expiresAt <= clock_timestamp() RETURNING` bajo `READ COMMITTED`; el takeover reemplaza `payloadHash`, fija `PROCESSING`, limpia `appointmentId` y renueva TTL. Nunca dejar que la ruta de concurrencia propague unique violation. Si no hay fila retornada, SELECT en nueva sentencia lee el ganador comprometido: mismo hash devuelve solo `{ appointmentId, replayed: true }`, distinto hash da 409 sin datos. `PROCESSING` no es visible hasta commit; si el owner rollbackea, el waiter puede reclamar y crear.
- No borrar ni reasignar identidad guest: a los 24 meses de la cita más reciente, anonimizar nombre/email/teléfono in-place y conservar guestId/FK e histórico; posponer ante cita futura/activa o legal hold administrativo auditado.
- Calcular `eligibleAt = MAX(endsAt) + 24 meses`; cualquier cita `PENDING`/`CONFIRMED`, `endsAt > now`, temporalidad legacy incompleta o hold activo bloquea el procesamiento y emite señal operativa. No estimar `endsAt` desde Catalog actual para poder borrar PII.
- Job: reclamar con `FOR UPDATE SKIP LOCKED`, lease de 5 minutos renovado cada minuto y fencing token; 10 intentos, backoff de 1 minuto a 24 horas, luego `FAILED` + alerta. Reactivación requiere capability de plataforma `GUEST_RETENTION_RETRY` y evento en `GuestRetentionJobAudit`; durante la anonimización revalidar elegibilidad y hold en la misma transacción.
- HOLD/RELEASE requieren `GUEST_RETENTION_HOLD`; ambas acciones y `GUEST_RETENTION_RETRY` registran actor, motivo y fecha. No exponerlas a `OWNER`/`ADMIN` sin la capability concedida explícitamente.
- La persistencia de elegibilidad, estado, lease/reintentos y auditoría de legal hold sigue D0-12 aprobado en [01-DECISIONES.md](01-DECISIONES.md); no alterar sus políticas sin nueva aprobación.
- Migrar filas ambiguas con inventario y mapping aprobado; no escoger silenciosamente cliente o guest. Aplicar la clasificación y secuencia DDL de D0-1 en [01-DECISIONES.md](01-DECISIONES.md); la migración falla cerrada ante filas sin disposición.
- El controller no consulta Prisma; la autorización/creación pasa por el caso de uso y sus puertos.

## Aceptación

- La regla XOR se valida en dominio y se garantiza en DB para escrituras concurrentes y procesos no HTTP.
- Datos preexistentes inválidos se reportan y reconcilian antes de aplicar la restricción.
- Pruebas HTTP cubren cliente, guest, límites (incluido `429 Retry-After`), reintento idempotente sin duplicado, aislamiento tenant, actor no permitido y filas ambiguas.
- El rate limit funciona entre instancias (no memoria local); datastore no disponible falla cerrado con error explícito y no crea la cita.
- Tests DB fuerzan key ausente/malformada, misma key concurrente (ambos commits), ganador rollback, payload conflictivo sin filtración, takeover expirado/competido y rollback de takeover; verifican replay mínimo sin PII, sin cita huérfana ni key completada sin cita.
- Tests del job verifican cálculo temporal, cita futura/activa o con `endsAt` incompleto, carreras entre lease/cita nueva/hold, recuperación tras vencimiento del lease, agotamiento y reactivación de intentos, autorización de capabilities, FK/histórico preservados y auditoría de HOLD/RELEASE/retry.

## Estado de implementación

- **Estado:** `CLOSED / VALIDACIÓN COMPLETA` (2026-11-19). Las siete integraciones PostgreSQL y la integración del limiter contra Redis Upstash dedicado pasaron; el Redis respondió PING y el script Lua verificó concurrencia y Retry-After. La suite backend pasó 756 pruebas y `npm run build` pasó. Misión 2 queda habilitada según dependencias.
- **Esquema y Migración:**
  - Migración `20261118150000_appointment_participant_guest_retention/migration.sql` con preflight clasificatorio fail-closed, claves foráneas `ON DELETE RESTRICT` (D0-1), constraint CHECK XOR `Appointment_participant_xor_check`, tablas `GuestIdempotencyRecord` (D0-2) y ciclo `GuestRetention`, `GuestRetentionHoldEvent`, `GuestRetentionJobAudit` (D0-12).
  - Modelos sincronizados en [schema.prisma](../../prisma/schema.prisma) y cliente generado.
- **Dominio:**
  - `AppointmentParticipant`: invariante de participante estricto XOR (`clientProfileId XOR guestId`).
  - `guest-retention`: cálculo de `eligibleAt = MAX(endsAt) + 24 meses`, backoff exponencial con cap de 24h, evaluación de citas bloqueantes y temporalidad legacy incompleta.
  - Errores de dominio tipados y mapeados a respuestas HTTP específicas.
- **Aplicación y Puertos:**
  - `ClientProfileLookupPort`, `IdempotencyRepositoryPort`, `DistributedRateLimiterPort`, `GuestRetentionRepositoryPort`, `RetentionAuthorizationPort`.
  - Protocolo de idempotencia D0-2: `validateIdempotencyKey` (32 bytes CSPRNG en base64url 43 chars sin padding), `computePayloadHash` (HMAC-SHA-256 versionado canónico).
  - Casos de uso: `CreateGuestAppointmentUseCase`, `ApplyGuestLegalHoldUseCase`, `ReleaseGuestLegalHoldUseCase`, `RetryGuestRetentionJobUseCase`, `ProcessGuestRetentionBatchUseCase`.
- **Infraestructura y HTTP:**
  - `PrismaClientProfileLookup`: controller desacoplado de Prisma.
  - `PrismaIdempotencyRepository`: `INSERT ... ON CONFLICT DO UPDATE ... WHERE expiresAt <= clock_timestamp() RETURNING` bajo PostgreSQL `READ COMMITTED`.
  - `PrismaGuestRetentionRepository`: soporte atómico con `FOR UPDATE SKIP LOCKED`, fencing lease y anonimización in-place.
  - `RedisDistributedRateLimiter`: ventana móvil distribuida 5/15 min y 20/24 h por IP+tenant, con fallo cerrado.
  - `PlatformRetentionAuthorization`: autorización estricta por capabilities (`GUEST_RETENTION_HOLD`, `GUEST_RETENTION_RETRY`), denegando roles genéricos `ADMIN`/`OWNER`.
  - `AppointmentsController`, `appointments.routes.ts`, `appointments.wiring.ts`, `app.wiring.ts` y soporte automático de `Retry-After` en `errorHandler.ts`.
- **Evidencia de Pruebas:**
  - 64 pruebas unitarias y de contrato HTTP passing al 100% en:
    - [appointment-participant.unit.test.ts](../../tests/appointments/appointment-participant.unit.test.ts)
    - [guest-idempotency-key.unit.test.ts](../../tests/appointments/guest-idempotency-key.unit.test.ts)
    - [guest-payload-hasher.unit.test.ts](../../tests/appointments/guest-payload-hasher.unit.test.ts)
    - [distributed-rate-limiter.unit.test.ts](../../tests/appointments/distributed-rate-limiter.unit.test.ts)
    - [guest-retention-policy.unit.test.ts](../../tests/appointments/guest-retention-policy.unit.test.ts)
    - [guest-retention-authorization.unit.test.ts](../../tests/appointments/guest-retention-authorization.unit.test.ts)
    - [guest-retention-job.unit.test.ts](../../tests/appointments/guest-retention-job.unit.test.ts)
    - [create-guest-appointment.use-case.unit.test.ts](../../tests/appointments/create-guest-appointment.use-case.unit.test.ts)
    - [appointments-participant-http.test.ts](../../tests/appointments/appointments-participant-http.test.ts)
    - [retention-worker.unit.test.ts](../../tests/appointments/retention-worker.unit.test.ts)
  - `npx tsc --noEmit` y `npm run build` ejecutados con 0 errores.

## Resolución de Hallazgos del Code Review

1. **P1 — Reserva guest e idempotencia en una sola transacción:** Resuelto. `claimOrTakeoverKey`, `bookingDelegate.book`, `upsertEligibility` y `completeKey` se ejecutan dentro del mismo `transactionRunner.run` en `CreateGuestAppointmentUseCase`.
2. **P1 — Replays concurrentes sin 409 prematuro:** Resuelto. El waiter espera el commit de la clave en PostgreSQL; lectura de confirmación evalúa payload para retornar replay `200` o conflicto `409` con sondeo breve ante carreras milimétricas.
3. **P1 — Redis del limiter en composition root:** Resuelto. `src/app.wiring.ts` inicializa `IORedis` desde `process.env.REDIS_URL` y lo inyecta a `createAppointmentsCompositionRoot`.
4. **P1 — Legal Hold serializado con anonimizador:** Resuelto. `addHoldEvent` bloquea `GuestRetention` con `FOR UPDATE` dentro de la transacción, compartiendo el mismo punto de serialización que `anonymizeGuestIfEligible`.
5. **P1 — Elegibilidad recalculada con `MAX(endsAt)`:** Resuelto. `AppointmentService.createGuestBooking` consulta el `_max.endsAt` de todas las citas del guest antes de calcular `eligibleAt`.
6. **P1 — Cron job de retención registrado:** Resuelto. `appointment.worker.ts` registra cron periódica (`*/5 * * * *`) que invoca `runGuestRetentionJob` para procesar lotes y renovar leases.
7. **P1 — Backfill de invitados preexistentes:** Resuelto. `migration.sql` incluye bloque `INSERT INTO "GuestRetention" ... SELECT ... LEFT JOIN (MAX endsAt)` asegurando que todos los `GuestClient` legacy tengan registro de retención.
8. **P1 — Secreto HMAC sin fallback inseguro:** Resuelto. `payload-hasher.ts` exige `IDEMPOTENCY_HMAC_SECRET` y rechaza arranques inseguros fuera de tests.
9. **P2 — FK para `appointmentId` en registro idempotente:** Resuelto. Añadida clave foránea `REFERENCES Appointment(id) ON DELETE SET NULL` en esquema y migración.
10. **P2 — Aritmética de calendario para suma de meses:** Resuelto. `addUtcMonths` implementa cálculo explícito con ajuste de fin de mes, evitando desbordamientos en `setUTCMonth`.
11. **P1 — Reversión de claim si booking es null:** Resuelto. En `CreateGuestAppointmentUseCase`, si el delegado devuelve `null` (ej. 404 perfil/oferta), se lanza un error centinela que provoca el rollback inmediato de la transacción para no persistir el claim en `PROCESSING`.
12. **P1 — Limiter atómico sin eliminación de consumos concurrentes:** Resuelto. `RedisDistributedRateLimiter` utiliza un script Lua atómico que verifica el límite antes de insertar el miembro, eliminando la llamada post-facto `zremrangebyscore` que borraba consumos legítimos concurrentes.
13. **P2 — Renovación activa de lease en lote:** Resuelto. `ProcessGuestRetentionBatchUseCase` invoca `renewLease` antes de procesar cada elemento del lote y reduce el tamaño por defecto a 25 para garantizar fencing token vigente.
14. **P2 — Inversión de dependencias en Application:** Resuelto. `CreateGuestAppointmentUseCase` eliminó toda referencia a `PrismaTransactionRunner`; ahora requiere `TransactionRunner` inyectado desde el composition root.
15. **P2 — Cálculo de `retryAfterMs` en Lua script:** Resuelto. La fórmula `oldestScore + (nowMs - windowStartMs) - nowMs` se simplificaba a la *edad* del consumo más antiguo en vez del *tiempo restante* para que expire. Corregido a `oldestScore + windowMs - nowMs`, consistente con el fallback en memoria.
16. **P2 — Rotación de secretos HMAC:** Implementada con keyring versionado. Configurar `IDEMPOTENCY_HMAC_KEYS` como objeto JSON (`{"1":"secreto-anterior","2":"secreto-nuevo"}`) y `IDEMPOTENCY_HMAC_ACTIVE_VERSION=2`; conservar las versiones antiguas mientras existan registros que las referencien. `IDEMPOTENCY_HMAC_SECRET` sigue admitido para instalaciones v1 durante la migración.
17. **P2 — 404 de disponibilidad ambiguo:** Resuelto con mensaje genérico común para profesional o servicio no encontrado/no reservable.
18. **Pruebas de integración PostgreSQL/Redis:** Añadidas pruebas dedicadas para claims concurrentes, rollback, takeover, ejecución del Lua real concurrente y `Retry-After`. PostgreSQL requiere `RUN_POSTGRES_INTEGRATION=1`, `TEST_DATABASE_URL_PSG`, `TEST_DATABASE_HOST` fijado y nombre de base de test. El test crea su cliente Prisma con esa URL y verifica `current_database()` antes de escribir. Cada corrida usa UUID/tenant aleatorio y limpia solo sus pares operación/keyHash. Redis solo lee `TEST_REDIS_URL` y valida que su host coincida con el `TEST_REDIS_HOST` fijado bajo `*.upstash.io`; no utiliza fallback a `REDIS_URL`.
19. **Validación del keyring HMAC:** Se rechazan valores vacíos o menores de 32 caracteres tanto en la clave legacy como en cada entrada versionada. `validateHmacConfiguration()` se ejecuta al cargar `app.wiring.ts`, de modo que una versión activa sin clave impide arrancar el servidor.
20. **Pruebas adicionales de aceptación:** La integración PostgreSQL también prueba rollback desde `CreateGuestAppointmentUseCase` con el runner y repositorio reales, y compite HOLD contra anonimización verificando que un HOLD persistido conserva la PII. La integración Redis siembra un evento de edad conocida y verifica el tiempo restante esperado del Retry-After.
21. **Ejecución en servicios de test (2026-11-19):** Se aplicó la migración pendiente en el proyecto Neon de test. Las 7 integraciones PostgreSQL pasaron. La suite backend pasó 756/756 (incluyó las 7 PostgreSQL; Redis quedó omitido en esa corrida), y luego ambas suites de integración juntas pasaron 8/8 con Redis Upstash dedicado. El PING fue `PONG`; el test Lua confirmó cinco consumos permitidos de doce concurrentes y un Retry-After restante de 49–50 segundos para un evento de 10 segundos en ventana de 60 segundos. `npm run build` pasó.
22. **Host Redis fijado:** En el `.env` local se configuró `TEST_REDIS_URL` con la URL dedicada y `TEST_REDIS_HOST` como pin no secreto del host. La prueba exige la primera y valida el segundo bajo `*.upstash.io`; nunca usa `REDIS_URL`. No se imprimió la URL ni sus credenciales.
