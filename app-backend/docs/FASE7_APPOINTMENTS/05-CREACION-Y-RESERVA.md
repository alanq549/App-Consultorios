# Misión 4 — Creación y reserva

## Estado

**`CLOSED / CODE REVIEW APPROVED` (2026-11-20).** Code review aprobó la integración PostgreSQL con un único `PrismaClient(TEST_DATABASE_URL_PSG)` explícito en guarda, fixtures, UoW, locks, reserva autenticada/guest y outbox. Las pruebas cubren la carrera de reservas, bloqueo de perfil, zona horaria y guest; outbox persiste junto a la cita y su worker confirma notificaciones en transacción. Pasaron 36 pruebas relevantes en siete archivos y build.

## Objetivo

Migrar reservas autenticadas y guest a casos de uso, preservando las garantías transaccionales aprobadas en Fase 5/6.

## Archivos a crear/tocar

- `appointments/application/use-cases/`: `CreateAppointment` y `CreateGuestAppointment` (o política compartida aprobada).
- Definir puertos en `application/ports/`: `AppointmentUnitOfWork.run(work(tx))`, `ReservationLockPort.lockForBooking(profileId,serviceId,tx)` e `IdempotencyRepository`; contratos Catalog y Scheduling.
- Adaptadores Prisma, composición en `app.wiring.ts`, controller/routes y pruebas.

## Reglas

- El caso de uso deriva actor y tenant; no recibe propietario confiable desde el body.
- El caso de uso depende del port `AppointmentUnitOfWork`; su adaptador infraestructura abre una única transacción y entrega el mismo `TransactionContext` a todos los ports.
- Application importa `TransactionContext` solo como tipo compartido; no importa `shared/database`, Prisma ni adaptadores concretos.
- `ReservationLockPort.lockForBooking(profileId,serviceId,tx)` adquiere perfil y luego oferta; adaptador infraestructura delega a helpers compartidos. `app.wiring.ts` conecta runner y adaptador.
- Orden obligatorio al inicio, antes de lecturas: lock de `ProfessionalProfile` (Fase 6) → lock de `Service` (Fase 5); luego leer afiliación/oferta, zona, horario y citas.
- Ejecutar `AppointmentUnitOfWork` con aislamiento PostgreSQL `READ COMMITTED`.
- Secuencia del caso de uso: middleware valida `X-Tenant-ID` y entrega el tenant confiable; validar forma/normalización del DTO; abrir UoW; para guest reclamar la key/payload (hash incluye el tenant validado) dentro de esa UoW; tomar locks Profile → Service antes de leer dichos agregados; resolver afiliación/oferta y snapshots; validar el slot con Scheduling; persistir Appointment, evento(s) de outbox y completar idempotencia guest; commit; responder. El caso de uso no acepta `tenantId` confiable desde el body. No hay emisión externa antes del commit.
- Guest: aplicar el contrato aprobado de key, payloadHash, takeover expirado y respuesta mínima de replay en [01-DECISIONES.md](01-DECISIONES.md). Cualquier cambio requiere nueva aprobación D0-2.
- Reclamar con `INSERT ... ON CONFLICT DO UPDATE ... WHERE expiresAt <= clock_timestamp() RETURNING`; en takeover reemplazar payloadHash, fijar PROCESSING, limpiar appointmentId y renovar TTL dentro de la misma transacción que crea la cita y finaliza COMPLETED.
- Si no retorna fila, no hubo excepción: SELECT en la siguiente sentencia lee el registro comprometido tras esperar al ganador. Mismo payload devuelve solo el recibo mínimo aprobado; payload distinto → 409 sin filtrar contenido. Si el ganador rollbackea, ON CONFLICT permite al waiter reclamar; PROCESSING no comprometido no se expone.
- No invocar la proyección pública `GetAvailability`. Definir port interno `ValidateBookableSlot(input, tx)` de Scheduling que valida bloque/alineación/ocupación con ese tx; no abre runner, transacción ni lock propio.
- Persistir appointment, idempotency record y el evento `APPOINTMENT_CREATED` en `AppointmentOutboxEvent` dentro de esa transacción; el worker inserta las notificaciones y reconoce el evento en la misma transacción para permitir reintentos seguros. Constraint `EXCLUDE` es autoridad final de no solapamiento.
- La disponibilidad pública no retiene reservas; concurrencia final protegida por lock Profile y constraint de Fase 6.
- Publicar solo hechos confirmados tras commit según D0-10; no enviar email dentro de la transacción.

## Aceptación

- Misma política para reserva normal/guest donde aplique, con autorización diferenciada.
- Pruebas DB reales cubren key ausente/malformada y formato/entropía cliente; misma key concurrente (una cita, replay mínimo sin PII, transacción exitosa); payload distinto → 409 sin filtración; takeover expirado que sustituye payloadHash/estado/appointmentId; takeover competido y rollback de primera creación/takeover; precio/duración concurrentes con Catalog, cambios de agenda y reservas solapadas.
- La respuesta recién creada se construye desde snapshots, no desde relaciones Prisma mutables.
- Fallo en cualquier paso revierte cita, snapshots, outbox y cambio/reclamo de idempotencia; un error de conflicto de slot o constraint de exclusión se traduce al error HTTP aprobado sin dejar key `COMPLETED`.
- Dependency test asegura que domain/application no importen Prisma ni `shared/database`; test del wiring verifica mismo objeto `TransactionContext` en locks, Catalog, Scheduling, idempotencia, outbox y repository, además del orden de locks.
