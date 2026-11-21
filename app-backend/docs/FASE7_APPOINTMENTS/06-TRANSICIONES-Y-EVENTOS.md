# Misión 5 — Transiciones, worker y eventos

## Estado

**`CLOSED / CODE REVIEW APPROVED` (2026-11-20).** Veredicto del reviewer: “Misión 5 aprobada; no encontré hallazgos bloqueantes”. Se cierra tras la implementación y validación PostgreSQL/Redis registradas abajo. Misión 6 queda habilitada.

### Evidencia actual de implementación

- La migración `20261120140000_appointment_outbox_delivery_contract` se aplicó a la base aislada `appointments_test` tras validar host y nombre. Se corrigió el nombre de un índice que PostgreSQL truncaba y colisionaba.
- La integración dirigida M5 ejecutó PostgreSQL y Redis Upstash reales: reserva/rollback, transiciones HTTP concurrentes por actor, dos dispatchers, retry y `OutboxAttempt`, publicación Redis con `eventId` estable, takeover/fencing, renovación de lease, orden ordinal/versionado, bloqueo por DLQ/redrive, alerta, límite de redrive, deduplicación de notificaciones y purga de retención. Estas ejecuciones dirigidas pasaron; los casos operativos requieren `RUN_POSTGRES_INTEGRATION=1` y `RUN_OUTBOX_INTEGRATION=1`.
- La suite completa pasó 780 pruebas y omitió 22 por flags de integración; después se añadieron dos casos dirigidos más (rollback HTTP/outbox y renovación de lease), que también pasaron. Build pasó tras la última modificación de producción.
- El redrive se limita a usuarios `ADMIN` tanto en la ruta HTTP como en el caso de uso; `KEEP_DEAD` y `REQUEST_POLICY_CHANGE` generan auditoría y no saltan el máximo aprobado.

**Estado de salida:** implementación, validación local y code review aprobados. Misión 5 está cerrada; Misión 6 queda habilitada.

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

## Nota operativa de desarrollo (2026-11-20)

- El worker necesita que estén aplicadas las migraciones `20261120100000_appointment_created_outbox` y `20261120140000_appointment_outbox_delivery_contract`. En el entorno de desarrollo configurado faltaban seis migraciones; tras confirmación del owner se ejecutó `npx prisma migrate deploy`, se verificaron las tablas del outbox y se comprobó el historial de las seis migraciones.
- La primera ejecución de `npm run dev` después de migrar encontró ofertas seed legacy sin afiliación reservable. El seed ahora omite solo la cita demo que depende de esas ofertas; conserva los perfiles/usuarios seed y mantiene estricta la función de seed para fixtures reservables. La integración PostgreSQL seed pasó 4/4.
- `npm run dev` completó los seeds y abrió el puerto HTTP local. Una solicitud vacía a `/api/auth/register` recibió `400` de validación, confirmando conectividad de la ruta sin crear un usuario.
