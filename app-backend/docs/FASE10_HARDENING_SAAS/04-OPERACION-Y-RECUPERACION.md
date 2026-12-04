# Fase 10 — Operación y recuperación

## Estado

**Estado: validación técnica y simulacro de reconstrucción completados; revisión independiente final pendiente antes del deploy.** El owner autorizó terminar Fase 10 (2026-12-02). El proyecto podrá publicarse como portafolio con datos sintéticos; no es operación comercial. La producción comercial, con datos reales o actividad comercial, requiere gates legales, de privacidad, retención y operación adicionales, que no bloquean por sí solos el deploy de portafolio.

### Estados y alcance de los gates

- **Desarrollo local:** ejecución y pruebas en el equipo del desarrollador.
- **Deploy de portafolio:** servicio publicado en Neon/Render con datos sintéticos. Requiere migraciones verificadas, roles mínimos, Redis/workers, restore aislado probado y revisión de seguridad. El storage persistente en Render es opcional: el owner no contratará un disk de pago y acepta volver a subir los archivos sintéticos tras un redeploy/restore.
- **Producción comercial:** servicio con pacientes, datos reales o actividad comercial. Además de los controles anteriores, requiere aprobar los gates legales, de privacidad, retención y operación correspondientes.
- **Fase 9:** la purga de Reviews conserva su propio gate y permanece deshabilitada hasta completar su verificación independiente.

### Gate técnico (2026-12-02)

- El schema no contiene planes SaaS ni suscripciones; no se introduce un límite comercial implícito. Las cuotas de especialidades existentes son controles de dominio con pruebas de concurrencia y no se reinterpretan como planes.
- Se añadió `WORKERS_ENABLED` como kill switch global. En test runtime los workers quedan apagados por defecto; se opta explícitamente por `WORKERS_ENABLED=true` para probarlos. El worker de purga de auditoría de Fase 9 requiere además `REVIEW_AUDIT_PURGE_ENABLED=true` y la credencial dedicada.
- Los logs HTTP, archivos y workers intervenidos registran solo códigos Prisma/SO allowlisted o códigos genéricos. No guardan mensajes, payloads, tokens, correo ni rutas locales en esos caminos.
- `FILE_STORAGE_ROOT` permite montar uploads en almacenamiento persistente del servicio para un despliegue de portafolio; el default local sigue en `public/`.
- Se añadió contexto de request con `X-Request-Id` validado/generado y códigos de error operativos allowlisted. Pruebas locales, build y validación Prisma pasan; no se verificaron logs/alertas del proveedor ni restore real.

### Objetivo de recuperación del portafolio

**Aprobación del owner (2026-12-03):** aplica a todas las bases del proyecto de portafolio con datos sintéticos, incluida la base enlazada por `DATABASE_URL_psg` aunque su nombre/uso previo parezca de producción. Se aprueba un **RTO máximo de un día hábil** para reconstruir backend y DB desde el último commit y seeds versionados. El **RPO para cambios manuales sintéticos no versionados es la última seed versionada**: se acepta perder todos los cambios hechos después de esa seed. Los archivos se conservan si están en el disk persistente; si se pierden, se acepta volver a subir fixtures sintéticos. Esto no aprueba pacientes, datos reales ni producción comercial.

**Simulacro de reconstrucción (2026-12-03):** exclusivamente en `appointments_test`, se aplicó `prisma migrate reset --force` y se ejecutó `runSeeds()` con `PAYMENTS_SANDBOX_SEED=false`. Las 32 migraciones y las seeds terminaron en 40,4 segundos; `prisma migrate status` confirmó schema actualizado. Conteos sintéticos: 5 usuarios, 0 tenants, 2 perfiles profesionales, 2 clientes, 5 especialidades, 3 servicios y 4 horarios. El resultado está bajo el RTO aprobado de un día hábil y reproduce el RPO de volver a la seed versionada. Es una reconstrucción desde migraciones+seed, no PITR del proveedor. Los archivos sintéticos se vuelven a subir según aceptación del owner.

### Credenciales y destinos de prueba

El owner aclara que no compartió valores de credenciales con este agente ni con otro, y que no se subieron a Git. Por tanto, **no hay una rotación pendiente por exposición en esta conversación**. La inspección local anterior solo identificó nombres de variables, nunca mostró sus valores. Si se detecta otra exposición concreta, rotar únicamente los secretos afectados.

- **Neon PostgreSQL:** `DATABASE_URL_psg` es la base del deploy de portafolio; `TEST_DATABASE_URL_PSG` apunta al destino aislado de pruebas (`appointments_test`). El código de integración exige esta separación. No se solicita rotación; verificar que las pruebas nunca sustituyan la URL de portafolio.
- **Redis:** el owner usará una sola instancia/base Redis por el límite del plan gratuito. Las integraciones pueden compartirla solo con `TEST_REDIS_ALLOW_SHARED_INSTANCE=true` y un `TEST_REDIS_NAMESPACE` explícito; `TEST_REDIS_URL` puede tomar `REDIS_URL` como fallback en ese modo. Las pruebas escriben claves/streams con ese namespace y no ejecutan `FLUSHDB`/`FLUSHALL`. En uso normal, `REDIS_URL` sigue siendo el endpoint de runtime. No cambiar ni rotar credenciales por una exposición no ocurrida.
- **Fase 9:** `REVIEW_AUDIT_PURGE_DATABASE_URL` es una conexión dedicada de esa fase. Mantener el worker de purga deshabilitado y no probarlo como parte de Fase 10.
- **Firma de app:** `JWT_SECRET`, `IDEMPOTENCY_HMAC_SECRET` y `BOOKING_HOLD_GUEST_TOKEN_KEYS` son secretos de runtime. No hay acción de rotación por esta conversación; si alguna vez se revocan, cambiar `JWT_SECRET` invalida sesiones/tokens existentes.
- **Correo:** `MAIL_PASS` (password/app-password de `MAIL_USER`/`GMAIL_USER`) se usa para correo. No se requiere revocarlo sin exposición.
- **Pagos sandbox:** `Access_Token`, `PAYEE_SECRET_MP_TEST` y `MERCADOPAGO_WEBHOOK_SECRET` son variables de pagos; las dos primeras son legacy y el código actual no las referencia. El seed consume `PAYEE_SECRET_MP_TEST_TENANT` si se habilita `PAYMENTS_SANDBOX_SEED`.
- **Cuenta seed:** `DEFAULT_ADMIN_PASSWORD` se usa al crear/sembrar el admin; no se solicita cambiarla por exposición en esta conversación.

`DATABASE_URL` apunta a PostgreSQL local, no a Neon/Render. `GMAIL_PASS` aparece en el `.env` local del frontend, pero no encontré uso de esa variable en el código frontend. No se inspeccionaron los valores del panel Render.

### Runbook de recuperación de proveedor

1. Pausar el servicio y detener escrituras/workers. Registrar instante del incidente sin copiar URLs ni credenciales.
2. En Neon, crear una branch nueva desde el instante/LSN a inspeccionar y comparar allí antes de cualquier cambio al branch de trabajo. El restore in-place reemplaza schema y datos del branch seleccionado; no usarlo como primer paso ([Neon Instant Restore](https://neon.tech/docs/postgres/backup-restore/branch-restore)).
3. En Render Postgres, usar PITR para crear una instancia de recuperación separada, validar datos y conexiones, y cambiar servicios solo tras esa comparación. No restaurar encima del origen a ciegas ([Render Recovery & Backups](https://render.com/docs/postgresql-backups)).
4. Si no se conserva estado necesario, crear base sintética vacía, ejecutar `prisma migrate deploy` y el seed del portfolio; verificar conteos, integridad, health y uploads.
5. Reanudar workers uno por uno con `WORKERS_ENABLED=true`; mantener la purga de Reviews apagada salvo que pase su gate de Fase 9.

Este runbook refleja las capacidades/documentación actual de proveedores; revisar plan, ventana y costo antes de usar PITR o persistent disks.

## Límites operativos por plan

Antes de implementar cuotas, acordar para cada recurso: plan/tenant aplicable, unidad medida, ventana temporal, límite duro/blando, concurrencia, comportamiento al alcanzar el límite, cambios de plan/prorrateo y política ante proveedor de configuración no disponible.

La autorización responde si la acción es permitida; la cuota responde si queda capacidad. No mezclar estos conceptos. La reserva de capacidad debe ser segura ante dos solicitudes concurrentes y liberar/corregir consumo ante rollback o cancelación. No derivar cuotas de variables dispersas ni permitir bypass silencioso. Exponer a la interfaz un error contractual y accionable, sin revelar límites internos sensibles.

## Logs, métricas y alertas

- Propagar `traceId`, contexto tenant confiable, contexto de job y actor/sistema; nunca usar tenant proporcionado por cliente sin validación.
- Redactar contraseñas, tokens, URLs de conexión, datos clínicos, comentarios, correo/teléfono innecesarios y payloads de eventos.
- Mantener logs estructurados para diagnóstico y auditoría de negocio en sus stores/contratos propios.
- Medir errores, latencia, retries, backlog/edad del outbox, dead letters, fallos de storage, límites rechazados, tareas de retención y estado de backups.
- Evitar etiquetas de métrica de cardinalidad ilimitada. Si se requiere desglose tenant-level, preferir consultas/dashboards controlados o sampling aprobado y verificar costo, privacidad y retención.
- Alertar sobre tenant ausente/mismatch, aumento de dead letters, worker sin progreso, jobs vencidos, storage huérfano y restauración fallida.

Cada alerta debe tener responsable, severidad, runbook, condición de recuperación y mecanismo para evitar que una acción de mitigación silencie una pérdida de datos.

## Backups y restauración

El owner aprobó los RPO/RTO del portafolio indicados arriba. Antes de ejecutar el restore del proveedor, registrar la cobertura real (DB, metadata y objetos), cifrado, acceso break-glass, retención, región y expiración configurados. No documentar “backup habilitado” como equivalente de “restore probado”.

Prueba de restauración en staging aislado:

1. Usar backup y objetos de prueba autorizados, con acceso restringido y sin secretos productivos en logs.
2. Restaurar DB y blobs/metadata en un namespace aislado; verificar integridad referencial y ownership tenant.
3. Aplicar migraciones requeridas y ejecutar verificaciones por tenant/cuenta, outbox pendiente, objetos ausentes/huérfanos y estado de retención/holds.
4. Medir tiempos frente al RPO/RTO aprobados; documentar huecos y procedimiento de recuperación.
5. Destruir o expirar el staging y los datos de prueba bajo política aprobada.

No restaurar datos reales en un entorno menos protegido. La prueba debe conservar evidencia reproducible sin credenciales ni contenido sensible.

## Migración, despliegue y rollback

Para cambios de persistencia usar etapas expand/compatibilidad, backfill reanudable, validación de conteos/invariantes, activación gradual y contract posterior. Backfill no asume una sola instancia ni tenant por defecto. Probar rollback antes de cambiar el servicio a la nueva versión/base y describir explícitamente cuándo rollback de aplicación requiere migración compensatoria.

Cada worker nuevo o cambiado dispone de kill switch, health/readiness observable, límites de concurrencia y runbook de pause/resume. La desactivación no debe perder eventos. Proteger secretos con manager externo; separar identidades de aplicación, migrador, worker y operador, con mínimos privilegios y rotación/revocación ensayadas.

## Gates operativos

- Credenciales: no se requiere rotación sin evidencia de exposición; no registrar valores en este plano.
- Deploy de portafolio / Fase 10: migraciones, integraciones Redis/roles mínimos y reconstrucción desde seed quedaron validadas en `appointments_test`. Antes del deploy falta la revisión independiente final. Mantener datos sintéticos; el owner acepta volver a subir uploads si desaparecen del filesystem efímero. No hay gate de rotación sin evidencia de exposición.
- Después del deploy de portafolio: ejecutar smoke tests HTTP, confirmar health/readiness y entrega/backlog de workers/outbox, revisar logs/alertas y registrar el período de observación con resultados.
- Producción comercial: no está autorizada por el deploy de portafolio; requiere gates legales, privacidad, retención y operación adicionales.
- Fase 8: su observación en Render sigue como seguimiento operativo separado.
- Fase 9: su cutover y purga siguen bloqueados por sus gates documentados; el worker permanece apagado.
