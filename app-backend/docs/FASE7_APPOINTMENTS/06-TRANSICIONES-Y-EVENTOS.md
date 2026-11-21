# Misión 5 — Transiciones, worker y eventos

## Estado

**`IN PROGRESS` (2026-11-20).** Misión 4 recibió veredicto de code review aprobado y quedó cerrada. Misión 5 queda habilitada; no cerrarla ni iniciar Misión 6 hasta completar su aceptación y recibir su propio veredicto de code review.

## Objetivo

Usar los mismos casos de uso y reglas para comandos HTTP y transiciones automáticas.

## Archivos a crear/tocar

- Casos de uso Confirm/Cancel/Complete en `appointments/application/`.
- Adaptador de persistencia y `appointment-lifecycle.ts` / `appointment.worker.ts`.
- Puerto `EventPublisher`; adapter de outbox o mecanismo aprobado por D0-10.
- `app.wiring.ts` ensambla dependencias; Appointments no importa NotificationService.

## Reglas

- Cambios de estado atómicos con estado esperado/versionado; reintentos no duplican transición ni efecto.
- Worker procesa `startsAt/endsAt` autoritativos; filas legacy irresolubles siguen política explícita y generan señal operativa.
- Aplicar misma autorización y matriz de lifecycle en worker y HTTP, con identidad de sistema explícita.
- Escribir evento de outbox en la misma transacción de dominio. Fila incluye eventId único, aggregateId, aggregateVersion, eventOrdinal contiguo desde 0 dentro de la versión, tipo, payload mínimo y fecha. Mantener unicidad `(aggregateId,aggregateVersion,type)` para deduplicar el mismo tipo y `(aggregateId,aggregateVersion,eventOrdinal)` para ordenar varios tipos dentro de una versión. El dispatcher publica por versión y ordinal, y no adelanta filas del agregado mientras exista una anterior sin entregar.
- Poll cada segundo en lotes de hasta 50; reclamar atómicamente con `FOR UPDATE SKIP LOCKED`, lease de 60 segundos renovado cada 20 segundos, `leaseToken` de fencing y `nextAttemptAt <= now`. Persistir cada intento en `OutboxAttempt` (incluido outcome/error) y cada redrive en `OutboxRedriveAudit` con actor/motivo.
- Por cada generación de entrega, el dispatcher reintenta con backoff exponencial+jitter de 1 s a 1 h. Al agotar los 10 intentos de esa generación, cambia el evento a `DEAD`, registra `deadLetterAt` y genera alerta; no inicia otra generación automáticamente. Un redrive autorizado conserva `eventId` e historial, incrementa `redriveCount` y `deliveryGeneration`, reinicia `attemptCount` y concede un presupuesto nuevo de hasta 10 intentos.
- Tras agotar los 3 redrives aprobados, el evento permanece `DEAD` y las versiones posteriores del agregado siguen bloqueadas; no se permite reinicio automático, redrive adicional ni omisión implícita. Registrar `KEEP_DEAD` o `REQUEST_POLICY_CHANGE` en `OutboxRedriveAudit`; solo una modificación y nueva aprobación de D0-10 puede autorizar un redrive adicional. Entrega es at-least-once; cada consumidor deduplica por `eventId`. Operar conforme al contrato aprobado en [01-DECISIONES.md](01-DECISIONES.md).
- No capturar errores como éxito ni hacer que el commit dependa del envío de email.

## Aceptación

- Pruebas DB de dos workers, reintento, fallo entre commit/publicación y transiciones concurrentes con actor.
- Una operación confirmada produce outbox idempotente; rollback no deja evento; crash entre entrega y ACK reintenta sin efecto duplicado. Probar orden entre dos eventos de la misma versión y versiones sucesivas, bloqueo por DLQ, y redrive con presupuesto nuevo acotado sin borrar el historial ni cambiar `eventId`.
- Observabilidad identifica eventos pendientes/fallidos y citas legacy omitidas.
- Probar vencimiento/renovación competida de lease, agotamiento del presupuesto por generación, máximo de 3 redrives, persistencia de auditorías, alertas DLQ y retención/purga por edad.
