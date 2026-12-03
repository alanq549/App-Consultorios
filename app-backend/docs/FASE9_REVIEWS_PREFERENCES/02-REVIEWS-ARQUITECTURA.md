# Fase 9 — Reviews: plano arquitectónico

## Contexto y responsabilidad

`reviews` es el bounded context que crea, consulta y gobierna reseñas posteriores a una cita. Su agregado raíz es `Review`; no incluye Appointment, ProfessionalProfile ni Notification. El `appointmentId` es una referencia de elegibilidad y contexto. La autoridad de cita y de participantes permanece en Appointments.

El diseño conserva el contrato actual de `AppointmentReviewEligibilityPort` para comprobar participación, estado y elegibilidad. Se revisará el port solo si falta un dato mínimo aprobado (por ejemplo, tenant snapshot); Appointments no debe devolver objetos Prisma ni convertirse en dueño de proyecciones Review.

## Invariantes de dominio propuestas

- Una review corresponde a exactamente una cita y la cita admite como máximo una review, reforzado por unicidad persistente y manejo de conflicto concurrente.
- Solo el cliente autenticado y participante puede crear; la cita debe estar `COMPLETED`. El profesional no puede reseñarse a sí mismo ni crear una review en nombre del cliente.
- Rating es entero dentro de rango aprobado (baseline actual 1–5); comment está limitado y validado.
- Review captura referencias/snapshots mínimos: `appointmentId`, `professionalProfileId`, `tenantIdSnapshot` y actor cliente. No copiar datos de perfil ni detalles clínicos.
- La tenant pertenencia histórica se deriva del snapshot inmutable de Appointment, nunca de la afiliación actual.
- Legacy sin evidencia suficiente no se incluye en listas scoped/públicas. El acceso por cita sigue limitado a participantes autorizados y devuelve respuesta uniforme para recurso inexistente/no autorizado.
- El contrato público propuesto sustituye la proyección legacy registrada en `BASELINE_DECISIONS.md` que incluía nombre, apellido y avatar del cliente. Vista pública: únicamente rating, comentario publicado y fecha de publicación. Vista del cliente participante: su review; vista del profesional: review y contexto mínimo sin PII del cliente; vista administrativa requiere permiso y auditoría explícitos. Ninguna vista pública incluye `appointmentId`, datos de la cita ni notas.
- Reintentos con mismo command/idempotency key no duplican Review ni efectos derivados. La unicidad de `appointmentId` protege aun cuando dos requests concurrentes pasen la lectura previa.
- Modificación, ocultamiento o borrado requieren política D9-5/D9-8 y auditoría; no mutar ratings desde controllers o jobs ad hoc.

## Capas hexagonales sugeridas

```text
reviews/
  domain/
    review.ts
    review-rating.ts
    review-policy.ts
    review-errors.ts
    repositories/review.repository.ts
  application/
    use-cases/create-review.use-case.ts
    use-cases/get-review-by-appointment.use-case.ts
    use-cases/list-professional-reviews.use-case.ts
    use-cases/list-reviews-by-appointments.use-case.ts
    ports/appointment-review-eligibility.port.ts
    ports/review-event-outbox.port.ts
    ports/unit-of-work.port.ts
    dto/
  infrastructure/
    prisma/prisma-review.repository.ts
    outbox/prisma-review-event-outbox.ts
  http/
    reviews.controller.ts
    reviews.routes.ts
    reviews.schemas.ts
    reviews.presenter.ts
```

Los nombres son ilustrativos; seguir los patrones ya aprobados del repositorio. Dominio no importa Prisma/Express. Application depende de interfaces locales y puertos de Appointments/transactional outbox. Infrastructure implementa persistencia, y el composition root cablea adaptadores.

## Casos de uso

### CreateReview

1. Recibir actor autenticado, `appointmentId`, rating, comentario y clave idempotente si el contrato actual soporta reintentos.
2. Consultar el port de Appointments por una proyección mínima para cliente, elegibilidad, estado, profesional y tenant snapshot.
3. Rechazar con error de dominio explícito si no existe, el actor no es cliente participante, la cita no está completada o no cumple D9.
4. Crear Review y el evento/outbox de forma atómica dentro de la unidad de trabajo del bounded context.
5. Responder un DTO estable mediante presenter; no retornar el modelo Prisma.

### Lecturas

- `GetReviewByAppointment`: autorizar participación a través del port; respuesta uniforme para inexistente/no autorizado; no aceptar ownership desde body.
- `ListProfessionalReviews`: resolver tenant context explícitamente; validar profesional/listado en ese tenant; consultar solo reviews asociadas a appointments con `tenantIdSnapshot` igual al tenant solicitado. Excluir legacy sin snapshot y campos de cliente no aprobados.
- `ListReviewsByAppointments`: validar tamaño máximo de lote, filtrar cada cita por participante y devolver solo las propias. No permitir que IDs en lote amplíen acceso.
- Paginación y ordenación deben estar acotados, estables y evitar un listado ilimitado; los detalles del cursor se definen con el contrato HTTP aprobado.

## Rating y eventos inter-contexto

- Reviews es la fuente de verdad de ratings que cuentan para reputación; no actualiza directamente `ProfessionalProfile.ratingAvg/ratingCount`.
- Cada Review tiene `aggregateVersion` monotónica, incrementada transaccionalmente por todo cambio que afecta publicación o rating.
- Crear `ReviewStateChanged` en outbox transaccional con `reviewId`, `aggregateVersion`, `professionalProfileId`, `tenantIdSnapshot`, `publicationState` y `effectiveRating` nullable. No incluir comment ni PII.
- Profiles mantiene una fila de proyección por `reviewId` con `lastAppliedVersion` y `effectiveRating` actualmente aplicado (nullable). En la misma transacción, al procesar un evento de versión mayor, bloquea/actualiza esa fila y el agregado `ratingAvg/ratingCount`: retira el rating previo si no era null, aplica el nuevo si no es null y guarda versión/valor nuevos. El conteo incrementa/decrementa solo al entrar/salir de la población que cuenta; cambios de rating reemplazan el valor sin cambiar el conteo. Duplicados y eventos viejos no mutan ni fila ni agregado. Un takedown/publicación incrementa versión; un `ReviewCreated` demorado de versión inferior no puede reactivar ni volver a contar la review.
- Cambios/retractaciones son eventos compensatorios nuevos y auditados; no editar eventos históricos. Un rebuild consulta el estado actual canónico de Reviews y reemplaza la proyección con una generación/versión controlada, no acumula replay de eventos.
- Consumers deben tolerar duplicado, desorden y retry. La reconciliación detecta diferencias contra Reviews y puede reconstruir sin contar dos veces.
- Notifications consume el hecho por su integración aprobada de Fase 8; la creación de notificación no participa como llamada directa dentro de `Review` ni puede revertir el commit de Review.

## Seguridad y compatibilidad

- Mantener rutas existentes al inicio; authorization reside en los casos de uso/puertos, no solo en middleware HTTP.
- `requireRole` solo comprueba el rol global del actor; no demuestra participación en la Appointment, ownership de Review ni membership/tenant scope. No usarlo como sustituto de autorización del recurso.
- Separar vista de propietario, profesional y lista pública; DTO público no incluye automáticamente `clientProfile`.
- No inferir tenant por `professionalProfileId`, afiliación actual ni ID recibido. Legacy ambiguo falla cerrado o queda en una ruta owner-only aprobada.
- La retención propuesta requiere FK `Review.appointmentId ON DELETE RESTRICT` mientras exista la review; borrado/anonimización de Appointment con review sigue workflow aprobado y auditado, nunca cascade físico silencioso.
- Errores de dominio se traducen en HTTP en presentation sin filtrar detalles internos. Las operaciones de acceso ajeno no deben confirmar existencia de una review/cita cuando la política exige 404 uniforme.

