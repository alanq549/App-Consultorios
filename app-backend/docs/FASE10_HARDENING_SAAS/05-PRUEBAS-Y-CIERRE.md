# Fase 10 — Pruebas y cierre

## Estado

**Estado: implementación y validación técnica de Fase 10 completadas; revisión independiente final pendiente.** D10-1..D10-12 están aprobadas. Pasaron `npm run build`, `npx tsc --noEmit --pretty false`, `npx prisma validate` y 16/16 integraciones PostgreSQL/Redis dirigidas en seis archivos, con rol temporal `SUPERUSER=false`, `BYPASSRLS=false`, eliminado al terminar. Las 32 migraciones quedaron aplicadas y verificadas; la reconstrucción sintética tomó 40,4 s. No se usó `neondb` ni se ejecutó la purga de Fase 9. La migración de restricciones a certificados es transaccional.

### Gates del deploy de portafolio

Deploy de la app en Neon/Render con datos sintéticos, sin pacientes ni actividad comercial:

1. **Aislamiento de destinos de prueba — validado.** PostgreSQL usa `DATABASE_URL_psg` para el portafolio y `TEST_DATABASE_URL_PSG` para `appointments_test`. Redis usa la instancia única del plan gratuito con opt-in y namespace; las suites limitan y limpian sus propias claves/streams, sin vaciar la base. No se presume exposición ni se exige rotación de credenciales.
2. **Aprobación RPO/RTO D10-10 — aprobada por el owner (2026-12-03).** Todas las DB del portafolio, incluida la conectada por `DATABASE_URL_psg`, son sintéticas y reconstruibles. RTO: un día hábil desde commit/seeds versionados. RPO: se acepta perder todos los cambios manuales sintéticos no versionados desde la última seed; archivos sintéticos se vuelven a subir si desaparecen del filesystem efímero.
3. **PostgreSQL aislado — completado.** Las 32 migraciones están aplicadas/verificadas; pasaron integraciones de outbox, cascadas de certificados y cleanup PostgreSQL→filesystem.
4. **Redis, workers y privilegios mínimos — completado.** Pasaron dispatcher, rate limiter y Scheduling con Redis namespaced, incluidos concurrencia, lease/fencing y redrive. Las integraciones PostgreSQL pasaron con rol temporal sin `SUPERUSER` ni `BYPASSRLS`; el rol y los grants fueron eliminados.
5. **Archivos en Render — comportamiento aceptado.** No se contratará persistent disk. El backend guarda los uploads en filesystem efímero; si desaparecen en redeploy/restore, se volverán a subir desde fixtures sintéticos. Esto no bloquea el deploy de portafolio.
6. **Restore aislado — reconstrucción completada.** En `appointments_test`, migraciones+seed sintético se reconstruyeron en 40,4 s y el schema quedó al día; cumple el RTO aprobado. No se probó PITR. No se requiere recuperar uploads sintéticos perdidos.
7. **Revisión independiente — pendiente.** Completar revisión de seguridad antes del deploy.
8. **Smoke tests y observación — pendiente de deploy.** Después publicar, registrar respuestas HTTP/flujo sintético, logs/alertas y observación del servicio.

Estos siete puntos son controles técnicos del deploy de portafolio. **Producción comercial** —con pacientes, datos reales o actividad comercial— requiere además aprobaciones legales, de privacidad, retención y operación; esos requisitos adicionales no bloquean por sí solos el deploy con datos sintéticos.

**Fase 9:** la purga de Reviews no forma parte del deploy de portafolio y permanece deshabilitada hasta completar sus gates específicos.

## Plan original de evidencia (referencia)

La sección siguiente conserva el plan de validación aprobado como referencia. El estado de cada gate y la evidencia ejecutada se resumen al inicio de este documento; ese resumen es el registro vigente. La revisión independiente final y los smoke tests posteriores al deploy siguen pendientes.

- [ ] Inventario de bounded contexts, owners, rutas, repositories, jobs, workers, outboxes, storage adapters y consumers afectados.
- [ ] Contrato de tenant/contexto derivado de decisiones de Fase 3 y lista de excepciones públicas/administrativas.
- [ ] Trazabilidad D10 → misión → port/caso de uso/adaptador → migración → prueba → runbook.
- [ ] Aprobaciones owner para comportamiento de cuotas, retención, auditoría, RPO/RTO y rollout.
- [ ] Análisis de datos legacy y plan de backfill reversible, idempotente y reanudable; sin presumir acceso a bases o servicios externos.

## Cobertura prevista y criterios de regresión

### Aislamiento y autorización

- Casos negativos cross-tenant para get/list/create/update/delete y referencias anidadas.
- Membership revocada, suspendida, duplicada, tenant inactivo, ID manipulado y `ADMIN` global sin permiso contextual.
- Verificación de que el tenant scope llega desde caso de uso hasta la query del adaptador; pruebas de integración validan la persistencia real, no solo mocks.
- Regresión de rutas públicas/guest, que no deben adquirir acceso a información privada por omitir actor.

### Workers y eventos

- Atomicidad de outbox, contrato versionado, deduplicación, orden/reordenamiento y consumer idempotente.
- Reclamación concurrente de leases, worker antiguo después de lease expiry, crash antes/después del efecto y redrive auditado.
- Tenant ausente/mismatch queda en estado recuperable con alerta; ningún caso se marca como procesado silenciosamente.
- Pruebas de carga acotadas para concurrencia, retries, backlog y degradación del proveedor sin eventos perdidos.

### Storage

- Usuario/tenant A no puede leer, firmar, reemplazar ni borrar objetos de B aun con key conocida.
- Rechazo de path/prefix controlado por cliente, metadata ausente, tipo/tamaño inválido y firma expirada.
- Reintentos de upload/delete, rollback de DB, objetos huérfanos y reconciliación report-only.
- Pruebas de contrato del `StoragePort` para adaptador local y adaptadores externos disponibles en test.

### Retención, cuotas y operación

- Holds bloquean borrado; elegibilidad se calcula con fechas autoritativas; ejecución concurrente y repetida es segura.
- Cuotas concurrentes no exceden límites ni consumen capacidad ante transacción fallida.
- Logs y métricas se verifican con datos centinela para demostrar redacción; no se emiten secretos/PII no autorizados.
- Restore en staging demuestra integridad, ownership, tiempo y procedimiento frente a RPO/RTO aprobados.
- La purga de Reviews tiene sus pruebas aisladas específicas en [03-DATOS-AUDITORIA-STORAGE.md](03-DATOS-AUDITORIA-STORAGE.md); no activar su worker como resultado automático de CI.

## Migración, regresión y revisión

Usar bases aisladas y datos sintéticos para migraciones, backfills, ACL, RLS, roles y restauración. Medir conteos antes/después; probar rerun, interrupción a mitad de lote, rollback y una instancia concurrente. Los secretos de entornos no se copian a fixtures ni se imprimen.

Antes de declarar cierre: typecheck/build, tests unitarios y de integración dirigidos, suite pertinente, pruebas de aislamiento, verificación de migración/rollback, revisión independiente y revisión de seguridad/privacidad según el alcance. Registrar fallas y excepciones como deuda explícita; no cambiar estado a cerrado por un build exitoso.

## Criterios de aceptación de referencia

- [ ] Ninguna ruta, caso de uso, worker o storage operation tenant-bound opera sin contexto autorizado.
- [ ] Los eventos críticos y sus efectos son recuperables e idempotentes bajo los escenarios de crash/retry acordados.
- [ ] Los objetos privados tienen ownership y autorización verificados, también al firmar URLs.
- [ ] Las políticas de retención/auditoría, cuotas, observabilidad y restore tienen owner, contrato y pruebas.
- [ ] Migraciones/backfills son auditables, repetibles y cuentan con rollback o estrategia compensatoria aprobada.
- [ ] Para el deploy de portafolio, existe evidencia de restauración aislada frente a objetivos RPO/RTO aprobados por el owner según D10-10.
- [ ] Los destinos PostgreSQL/Redis de test están aislados de los de runtime; no se registran valores de credenciales en Git, logs o documentación.
- [ ] Deploy de portafolio: gates técnicos anteriores completados y observación posterior registrada.
- [ ] Producción comercial: solo si se decide usar pacientes/datos reales/actividad comercial, aprobar además Legal/Privacidad, retención y operación.
- [ ] Fase 9 conserva sus gates independientes: revisión y regresión propias, verificación de purga aislada y worker deshabilitado hasta completarlos.
- [ ] Owner aprobó formalmente D10 y el cierre de Fase 10; deploy de portafolio y observación se registran como actividad separada.
