# Fase 10 — Aislamiento tenant y workers

## Estado y alcance

**Estado: `IMPLEMENTADA; INTEGRACIÓN AISLADA COMPLETADA` (2026-12-03).** D10-1..D10-4, D10-9 y D10-11 están aprobadas. La autorización de implementación para Misión 1 y su gate están registrados aquí. El owner permite usar y resetear las bases del proyecto de portafolio para validación sintética. El eventual despliegue será también de portafolio, sin pacientes ni operación comercial; no habilita por sí mismo la purga de Fase 9.

### Gate técnico registrado

**Baseline de revisión (2026-12-02):** inspección estática inicial del árbol local sobre composición HTTP (`auth.middleware`, `app.wiring`), Appointments, Reviews, Notifications, Profiles y sus workers/adaptadores Prisma. En ese momento se registraron como tareas verificar scope en operaciones HTTP/casos de uso/queries, validar tenant y agregado en jobs, y demostrar fencing/recuperación ante carrera y crash. Esas tareas se atendieron en la implementación y validación integradas documentadas abajo. La revisión inicial no probaba comportamiento de runtime; la evidencia de integración posterior cubre los escenarios ejecutados y no sustituye una revisión independiente final de seguridad, aún pendiente antes del deploy.

**Alcance autorizado:** endurecer resolución y propagación del tenant confiable; autorización de recurso tanto en aplicación como en query; contexto tenant inmutable para jobs tenant-bound; validación del agregado por el consumidor; idempotencia, lease/fencing, retries y redrive auditable en outboxes existentes; pruebas negativas y de recuperación. Se limita a los bounded contexts y workers existentes que transportan ese contexto. No añade un bus/servicio/tablas globales, no introduce RLS global, no cambia reglas de membership/afiliación, no modifica políticas de retención, cuotas, storage ni credenciales y no ejecuta purgas.

**Plan de validación:** typecheck/build; unitarias de casos de uso y consumidores; HTTP/DB con dos tenants sintéticos para get/list/mutaciones y referencias anidadas; membresía revocada/ausente y tenant manipulado; jobs duplicados, concurrentes, reordenados, vencidos y con tenant ausente/mismatch; crash antes/después del efecto y rollback atómico negocio+outbox; comprobar que ADMIN sin contexto no obtiene acceso tenant; revisar aislamiento hexagonal. Ejecutar solo en entorno local o base aislada sintética. Registrar comandos y resultados por cada cambio. Se permite `appointments_test` por autorización puntual del owner; no habilitar workers productivos.

**Autorización y alcance real (2026-12-02):** el owner aprobó D10-1..D10-12 y autorizó explícitamente usar, resetear y aplicar seeds a las bases del proyecto de portafolio. La operación prevista para validar Misión 1 apuntaba a `appointments_test`, pero la primera ejecución alcanzó `neondb` por una variable vacía de PowerShell. No es correcto decir que el acceso se limitó a `appointments_test`: también se reseteó `neondb`. La autorización previa del owner para resetear las bases del portafolio cubre el reemplazo del contenido de `neondb`; no se afirma que su contenido anterior se haya verificado como exclusivamente sintético, pues el reset eliminó esa evidencia. Neon/Render serán entornos de despliegue del portafolio, sin datos de pacientes ni operación comercial. El owner aclara que no compartió valores de credenciales ni los subió a Git; no hay rotación pendiente por exposición.

### Avance de implementación

- Notifications ahora valida referencias de cita en el consumidor durable: la cita debe existir, el `tenantIdSnapshot` debe coincidir con el evento y el destinatario debe ser cliente o profesional de esa cita. Las referencias inválidas se ponen en cuarentena/DLQ y no materializan notificación ni email.
- El consumidor del outbox de Appointments también contrasta `clientUserId` y `professionalUserId` con los participantes de la cita autoritativa antes de crear notificaciones; un destinatario manipulado queda en cuarentena.
- Review projection outbox persiste `tenantIdSnapshot`, con backfill desde el agregado Review, y el consumidor compara el scope y el perfil del evento contra la fuente autoritativa antes de aplicar el rating. La migración es aditiva y conserva `null` para registros personales/legacy; un tenant ausente en evento tenant-scoped falla cerrado.
- El dispatcher de Appointments y los consumidores guardan códigos operativos allowlisted; los errores de base/proveedor no se copian como texto arbitrario a `lastErrorCode`.
- El dispatcher de Appointments y los workers de Notifications guardan códigos operativos allowlisted; los errores de base/proveedor no se copian como texto arbitrario a `lastErrorCode`.
- Validación local: `npx prisma generate`, `npm run build` y `npx prisma validate` pasan. La regresión dirigida `tests/appointments/mission1-outbox-safety.unit.test.ts` cubre destinatario manipulado y sanitización de errores arbitrarios; el conjunto agrupado reportó 23 pruebas aprobadas en 6 archivos.
- Base aislada: `appointments_test` se reconstruyó con guardas de host/nombre, recibió las 32 migraciones y seeds sintéticos; `npx prisma migrate status` confirmó el esquema actualizado. Las seeds omitieron las citas demo al no tener tenant activo.
- Integraciones ejecutadas en `appointments_test`: `appointments-tenancy.http.test.ts` 23/23; `appointment-outbox.postgres.integration.test.ts` 1/1; `reviews-tenancy.http.test.ts` 19 aprobadas, 1 omitida; `notification-delivery-retention.integration.test.ts` 3/3. La prueba omitida verifica ACL de Fase 9 y no puede demostrar privilegio mínimo con el rol de prueba actual (`BYPASSRLS`); no se cambiaron grants.
- Revisión independiente estática completada sin hallazgos nuevos (2026-12-02).
- En el cierre local de Fase 10 se ejecutaron 15 archivos/89 pruebas unitarias y HTTP focalizadas; `npm run build` y `npx prisma validate` pasan. Esto no aplica migraciones nuevas ni verifica PostgreSQL/Redis.
- **Integración final (2026-12-03):** seis archivos dirigidos dieron 16/16 pruebas aprobadas: outbox PostgreSQL; dispatcher Redis con concurrencia, lease/fencing, retry y redrive; rate limiter Redis; concurrencia Scheduling; cascadas de certificados; y cleanup PostgreSQL→filesystem. Se ejecutaron con un rol temporal de `appointments_test` (`SUPERUSER=false`, `BYPASSRLS=false`) y Redis namespaced; el rol y sus grants se eliminaron al finalizar. Las 32 migraciones, incluidas las dos migraciones Fase 10, quedaron aplicadas. No se ejecutó la purga de Fase 9 ni se usó `neondb` en estas validaciones.
- **Misión 1 cerrada técnicamente.** No se desplegó esta implementación a Neon/Render.
- **Incidente y estado reportado de `neondb`:** la primera operación de reset alcanzó `neondb` por una asignación vacía de PowerShell. La salida de esa operación reportó las 30 migraciones aplicadas; después el seed estándar terminó, omitió las dos citas demo por ausencia de tenant activo y se ejecutó con `PAYMENTS_SANDBOX_SEED=false`. El reset/reseed fue aceptado por el owner como reemplazo de una base de portafolio. No se hizo una verificación posterior de solo lectura a `neondb`; el estado aquí descrito es el resultado reportado por esas operaciones. No se copiaron datos. `appointments_test` se reseteó y sembró por separado con guardas explícitas.

## Contexto de tenant

El tenant context es un valor de aplicación obtenido desde resolución confiable de tenant y validado contra el actor y su membership. Un header, parámetro, ID de archivo o campo del body puede seleccionar un tenant candidato, pero nunca prueba autorización por sí solo.

Reglas:

- Validar que el tenant exista y esté activo, y que el actor tenga membership activa y permiso para la acción. La afiliación profesional no sustituye esa membership.
- No inferir el tenant de `User.role`, de un ID enumerable, del tenant más reciente ni de un valor por defecto.
- Las superficies públicas o guest usan casos de uso separados y allowlists explícitas; no reciben contexto autenticado simulado.
- El contexto se transmite como dato tipado de aplicación. Dominio no importa middleware, Express, JWT ni Prisma.
- Acceso de plataforma ADMIN y operación de soporte se expresa con permiso y motivo explícitos; no reutiliza silenciosamente acceso tenant-scoped.

## Autorización en casos de uso y persistencia

Cada caso de uso define actor, tenant, recurso y permiso. El port de repositorio expone operaciones tenant-scoped, no métodos genéricos que acepten solo `resourceId`. El adaptador aplica tenant y ownership en la query o unidad transaccional correspondiente. Controllers traducen HTTP y no deciden ownership.

Para relaciones entre filas de tenant, evaluar constraints compuestas y claves foráneas cuando aporten una garantía persistente; no imponer una migración global sin inventario y plan de backfill. Las excepciones cross-tenant deben tener propietario, propósito, permiso auditado y pruebas propias.

## Trabajos asíncronos y eventos

Un mensaje tenant-bound debe identificar de forma inmutable:

- `eventId`/clave de idempotencia y tipo/versión del contrato;
- tenant de origen, actor o identidad de sistema y referencia al agregado;
- instante de ocurrencia y correlación/traza;
- estado durable de procesamiento, lease/reintentos y error operativo sanitizado según el mecanismo propietario.

El consumidor vuelve a comprobar que el agregado referenciado pertenece al tenant del mensaje. No confía en un campo aislado si contradice la fuente de persistencia. Mensajes legacy sin tenant solo pueden procesarse mediante una excepción explícita de migración/backfill con alcance limitado; no se convierten en globales por compatibilidad.

El evento se escribe en la misma transacción de dominio cuando el outbox del contexto lo soporta. Consumidores son idempotentes frente a duplicados, reordenamiento, timeout y crash entre efecto y ack. Recuperación reutiliza el outbox/worker de Fase 8 o el del contexto dueño, no una tabla compartida añadida sin ADR.

### Fallo cerrado y recuperación

- Tenant ausente, inválido o discordante: no ejecutar el efecto; dejar evidencia durable recuperable y alertar. No marcar como éxito ni descartar en silencio.
- Lease expirado: el evento puede reclamarse mediante operación atómica; un worker antiguo no puede confirmar después de perder el lease.
- Error transitorio: retry según política del contexto y límite aprobado. Error permanente o presupuesto agotado: estado operativo explícito y redrive auditado; no loop inmediato.
- El redrive conserva el historial, registra actor/motivo y define presupuesto para la nueva generación antes de habilitar operación.
- Métricas permiten saber backlog, antigüedad, expiración de lease, dead letters y fallos por tenant sin incluir payloads privados.

## Pruebas obligatorias

1. Mismo ID de recurso solicitado desde otro tenant: 404/resultado no revelador según contrato, sin mutación.
2. Tenant válido con membership inactiva, revocada o inexistente: denegación para rutas y casos de uso.
3. ID de tenant manipulado en header/body y membership válida solo en otro tenant.
4. Job válido, duplicado, concurrente, reordenado, expirado, crash antes/después del efecto y tenant mismatch.
5. Evento tenant-bound sin tenant y evento histórico en la excepción aprobada.
6. ADMIN global sin permiso de operación; soporte autorizado con alcance, motivo y auditoría.
7. Rollback transaccional: no queda evento publicado si falla la escritura de negocio.

El owner autorizó posteriormente (2026-12-02) usar/resetear las bases de portafolio y prevé despliegue en Neon/Render sin pacientes ni operación comercial. No se asume exposición de credenciales. Los fixtures deben ser sintéticos y contener tenants aislados, no copias de datos reales.
