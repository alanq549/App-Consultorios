# Fase 9 — Migración, pruebas y cierre

## Secuencia de integración

1. Registrar decisiones D9-1..D9-12 y validar contracts públicos con consumidores.
2. Crear puertos y casos de uso antes de mover persistencia; dejar Prisma tras adaptadores.
3. Migrar Reviews preservando rutas existentes, reemplazando el servicio estático por casos de uso y cableado explícito.
4. Persistir evento/outbox de Review en la misma transacción; integrar proyección de Profiles y consumo Notifications con deduplicación, manteniendo el producer legacy hasta cutover seguro.
5. Extraer Preferences personal, mantener una fachada HTTP/DTO compatible y coordinar provisioning de onboarding sin filtrar detalles de infraestructura.
6. Ejecutar backfill en modo auditable, comparar totales y probar restauración/rollback antes de retirar compatibilidad.
7. Eliminar wiring legacy solo cuando no haya consumers y el contrato HTTP/regresión esté validado. Cierre documental y estado de despliegue se registran separados.

## Corte local 2026-12-02

- La migración de Preferences no elimina `CustomConfig`: mantiene intacta la fuente legacy y agrega `PersonalPreferences` más `PreferencesBackfillAudit`. Los cambios de interfaz permanecen recuperables mediante la auditoría; las claves JSON no allowlisted no se activan.
- Opt-outs creados desde `notificationsEnabled=false` se limitan a `REVIEW_REQUEST`; categorías de cita, bienvenida y cuenta/sistema quedan clasificadas como operativas y excluidas. Nunca se infiere opt-in desde `true`.
- Auditoría de moderación conserva `changedFields` y digests HMAC versionados de los comentarios anterior/nuevo únicamente para cambios de comentario; no duplica texto en la tabla. La purga usa `SECURITY DEFINER` propiedad del rol `reviews_audit_purger` (`NOLOGIN`, no superuser/BYPASSRLS) con SELECT por columnas y UPDATE solo sobre digests/marca de purga; RLS lo limita a filas vencidas y la actualización exige los digests vacíos. La función fija `search_path` y valida `session_user = reviews_audit_worker`. Ese rol tiene solo EXECUTE en la función, credencial separada y sin acceso a tabla. La migración elimina toda membresía preexistente de `reviews_audit_purger` (aborta si el operador no puede revocarla). La prueba comprueba que ni `session_user` ni `current_user` de la app puedan asumir `reviews_audit_worker` o `reviews_audit_purger`, ni ejecutar la función. Verificar estos roles/ACL en la DB destino.
- Política operativa de portafolio, owner: usuario solicitante como owner del proyecto y decisor de producto (nombre no proporcionado), 2026-12-02. Alcance: datos sintéticos de Reviews; digest de comentario en auditoría expira a los 30 días de la corrección; un worker lo purga dentro de la siguiente hora. El digest no puede usarse para reconstruir el texto. Metadatos de auditoría sin contenido siguen bajo D9-8; los backups pueden retenerlos hasta la expiración del backup. Esta regla no constituye aprobación legal. Producción requiere revisión cualificada de Legal/Privacidad, confirmar derechos ARCO/holds y la retención de backups.
- Contexto legal revisado para el gate, sin emitir dictamen: LFPDPPP, texto vigente publicado por Cámara de Diputados, arts. 10, 18, 24–25. La ley exige supresión cuando dejan de ser necesarios y termina el plazo de conservación, además de medidas de seguridad y reglas de bloqueo/cancelación; no inferí de esos artículos un plazo universal para estas reseñas. [Texto oficial](https://www.diputados.gob.mx/LeyesBiblio/pdf/LFPDPPP.pdf).
- Para habilitar correcciones de comentario fuera de tests, configurar `REVIEW_MODERATION_AUDIT_HMAC_KEY` (mínimo 32 bytes) y `REVIEW_MODERATION_AUDIT_KEY_VERSION`; conservar la clave/version hasta que expiren todos sus digests. No registrar la clave en Git ni logs.
- La migración requiere `CREATEROLE` y permisos para crear la membresía temporal del migrador a `reviews_audit_purger`; la revoca en la misma transacción tras transferir la función. Configurar la contraseña de `reviews_audit_worker` fuera de la migración y proveerla como `REVIEW_AUDIT_PURGE_DATABASE_URL` solo al worker; no compartir la URL con la aplicación. La migración y la verificación de ACL esperan una base accesible.
- Rollback previo al cutover: detener escrituras de la nueva versión, mantener `CustomConfig`, y restaurar campos visuales desde `PersonalPreferences`/`PreferencesBackfillAudit`; derivar el booleano legacy conservadoramente como `false` si existe cualquier opt-out. No borrar tablas ni auditorías. Tras cutover, rollback de app requiere reconciliar primero los cambios de Preferences hacia `CustomConfig` y opt-outs hacia `false`; no reactivar emails por rollback.
- Estado de Fase 9 (2026-12-02): **IMPLEMENTADA PARA PORTAFOLIO CON UNA EXCEPCIÓN PENDIENTE**, aceptada como deuda técnica: “Validar en una base aislada que la app no pueda ejecutar la purga y que el worker solo elimine digests vencidos”. Esta etiqueta no afirma que la purga ni sus permisos se hayan verificado en runtime.
- Validación local actual (2026-12-02): **12 pruebas unitarias** en moderación, registro/onboarding y `/users/me`; `npm run build` de backend y frontend, `prisma validate` y `git diff --check` pasan. El frontend reporta un chunk de 792.91 kB (>500 kB).
- Migración limpia: base aislada `codex_fase9_fresh_20261202`, PostgreSQL accesible; `prisma migrate deploy` aplicó **29/29 migraciones** y `prisma migrate status` informó schema al día. Sin filas legacy, por ser una base vacía. La primera pasada encontró una concesión `EXECUTE` posterior al cambio de owner; se corrigió el orden en 1300, se agregó/reparó 1400 y ambas migraciones pasaron en la secuencia completa.
- Migración con datos legacy: en `appointments_test` se aplicaron 1300/1400. Conteos verificados: 8 `CustomConfig`, 8 `PreferencesBackfillAudit`, 33 `PersonalPreferences` para 33 usuarios; 0 usuarios sin preferencias. Los 8 configs tienen evidencia de backfill. El fixture no contiene `notificationsEnabled=false`; por eso no había opt-outs pendientes en sus datos reales.
- Backfill/rollback runtime en `appointments_test`: repetir las sentencias idempotentes mantuvo los conteos; una fila sintética `false` produjo solo `REVIEW_REQUEST/EMAIL`, una segunda ejecución no duplicó filas y cambiar el legacy a `true` no reactivó el opt-out. El probe se revirtió en transacción. Otro probe restauró `language/theme/layout` desde `PreferencesBackfillAudit` con 0 diferencias y también se revirtió; `CustomConfig` permanece intacta.
- Deuda técnica aceptada, no verificada en runtime: aunque la inspección estática de ACL/RLS pasó, no se ejecutó la prueba HTTP con credenciales reales, no se invocó la función con el login worker y no se probó la purga sobre filas vencidas/no vencidas. La URL seleccionada para el worker usa un username distinto de `reviews_audit_worker`; no conectarla ni habilitar el worker hasta corregirlo. No afirmar que la retención automática está operativa; usar solo datos sintéticos hasta cerrar la deuda.
- Credenciales: no se rotaron en esta sesión. Las credenciales que aparecieron en la salida de `.env` deben rotarse antes de volver a usar Neon o Render y actualizarse en sus destinos correspondientes. No registrar sus valores en el repositorio ni compartirlos por chat.
- Una cuenta auxiliar temporal `codex_fase9_app` de una pasada previa tenía grants amplios; se revocaron sus grants de tablas/secuencias/schema y se deshabilitó su login en `appointments_test`. La revisión automática rechazó una solicitud posterior para conceder grants amplios; no se aplicó ningún grant nuevo.
- La última suite amplia disponible reportó 82 archivos aprobados y 7 fallidos (598 pruebas aprobadas, 24 fallidas, 6 omitidas); incluía pruebas dependientes de DB/servicios y dos expectativas de coordinación de Catalog desactualizadas tras Fase 8. No se volvió a ejecutar completa después de corregir el ACL. Las 12 pruebas unitarias dirigidas sí se ejecutaron tras los últimos cambios.
- La revisión independiente final y la regresión completa siguen como controles pendientes antes del cutover, no como afirmación de que se aprobaron. El cutover productivo continúa separado y pendiente de coordinar Fase 8 y de la aprobación cualificada de Legal/Privacidad sobre retención, backups, holds y solicitudes ARCO; la política sintética de portafolio no la sustituye. La rotación de credenciales no se considera deuda aceptada y debe ocurrir antes de volver a usar Neon o Render.

## Pruebas requeridas

### Reviews

- Unit/domain: rating y comment válidos/inválidos, transición/publicación definida, mutabilidad/moderación según D9.
- Use case: cita completa del cliente correcto; cita pendiente/cancelada; actor profesional; cliente distinto; review duplicada; carrera de dos create; reintento idempotente.
- Tenant/privacy: dos tenants del mismo profesional, review bajo tenant distinto, afiliación cambiada/desactivada, legacy con `tenantIdSnapshot=null`, IDs adivinados y lotes mixtos. No filtrar PII ni reviews fuera del scope.
- DB: constraint única por Appointment, transacción Review+outbox atómica, rollback sin evento huérfano.
- Events/rating: duplicate/reorder/crash, inbox idempotente, reintento de consumer, edición/takedown auditado y reconstrucción de rating sin drift. Caso obligatorio: aplicar versión 3 takedown y después recibir versión 1 `ReviewCreated`; la proyección debe seguir excluyendo la review. Procesar dos veces la actualización/takedown de una misma versión y una secuencia fuera de orden; verificar que `lastAppliedVersion` y `effectiveRating` por review, junto con `ratingAvg/ratingCount`, cambian una sola vez y atómicamente. Verificar que rebuild representa el estado actual y no suma el historial dos veces.
- Retención/FK: Appointment con Review no se elimina en cascada; `RESTRICT` impide borrado físico mientras Review se conserva. Verificar workflow explícito auditado de takedown/anonimización y que ningún evento viejo republique una versión anterior.
- Privacidad: afirmar DTO distinto por vista; lista pública sin nombre/apellido/avatar/appointment ID/contexto de cita; cliente y profesional solo ven campos permitidos según ownership.
- HTTP: rutas legacy, validación de IDs, límites de lote/paginación, DTOs y errores 404/403 acordados.

### Preferences

- Solo actor propietario modifica/leé; ID enviado en body no cambia scope.
- Defaults y provisioning idempotente, creación concurrente única, reintento de onboarding sin resetear valores.
- Validación de enums/allowlist/version del JSON; rechazo o cuarentena trazable de claves desconocidas según decisión.
- Preservación de `/api/config/me`, integración de `/users/me` y backfill de `notificationsEnabled`: false produce opt-out de email opcional; true produce estado neutral sin consentimiento de email. Ninguno afecta in-app ni habilita push/SMS. Tras cutover solo Notifications es autoridad y no quedan dual reads/writes.
- Backfill: conteos, valores, claves desconocidas, rollback y re-ejecución sin duplicados/pérdidas.

## Criterios de aceptación

- Ningún controller/service legacy nuevo accede directamente a Prisma fuera de los adaptadores aprobados.
- No hay import de Express/Prisma desde dominio o casos de uso.
- No hay escritura de Reviews sobre ProfessionalProfile, ni notificación directa desde el agregado.
- Cero lecturas de review sin autorización/tenant scope explícito; la respuesta omite datos personales no aprobados.
- Preferences sigue personal; tenant configuration y notification consent no quedan duplicados.
- Migración preserva los datos acordados y tiene rollback probado.
- Typecheck, tests dirigidos, pruebas DB/HTTP afectadas, suite acordada y build exitosos; review independiente aprobada.
- No declarar despliegue/cutover listo por éxito local: verificar entorno y observación por separado.

