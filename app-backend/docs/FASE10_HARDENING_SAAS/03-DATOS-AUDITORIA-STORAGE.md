# Fase 10 — Datos, auditoría y storage

## Estado

**Estado: código Misión 2 e integración PostgreSQL→filesystem local completados; storage persistente de proveedor queda fuera del alcance aprobado.** El owner autorizó terminar Fase 10 (2026-12-02). D10-5..D10-7 están aprobadas. El scope actual no contiene archivos privados asociados a tenant: avatares son públicos y los certificados pertenecen al perfil profesional global. No se seleccionaron políticas legales de borrado; esas políticas adicionales serán necesarias para producción comercial con datos reales. La purga de Fase 9 conserva gates separados.

### Gate técnico e inventario (2026-12-02)

| Clase/recurso | Owner y scope | Controles existentes / resultado |
|---|---|---|
| Avatar de perfil | Perfil global del usuario, sin ownership tenant; publicación pública intencional | Upload autenticado, MIME/tamaño/magic bytes validados, nombre generado por servidor, `nosniff`; ahora la raíz física es configurable mediante `FILE_STORAGE_ROOT`. |
| Certificado profesional | Dueño: usuario profesional del perfil global, no tenant; contenido privado | Descarga autenticada y comparación de owner antes de resolver el archivo; resolución de Prisma y almacenamiento movidos detrás de ports de Profiles; nunca se sirve el directorio `/certificates` como estático. |
| Auditoría de afiliaciones | Tenant y afiliación | Eventos append-only; holds con actor, motivo, alcance y expiración; consulta/borrado valida tenant y holds en SQL. |
| Evidencia de moderación de Reviews | Digest de comentario, no comentario ni payload clínico | Política de portafolio de 30 días; worker separado y ahora deshabilitado si no se configura explícitamente `REVIEW_AUDIT_PURGE_ENABLED=true`. El gate de privilegios de Fase 9 sigue independiente. |
| Datos de guest | Guest global asociado a citas | Anonimización por job existente, con leases, holds y auditoría de retención; sin nuevo plazo de datos clínicos o financieros. |

**Cambios Misión 2:** `GetCertificateFileUseCase` usa `CertificateFileReaderPort` y `CertificateFileStoragePort`; `PrismaCertificateFileReader` comprueba owner desde el agregado y `LocalCertificateFileStorageAdapter` restringe rutas a `certificates/`. El root de uploads se comparte entre Multer, static avatars y ambos adaptadores mediante `FILE_STORAGE_ROOT` (por defecto `public/`). Los logs de filesystem solo emiten códigos allowlisted/genéricos, nunca paths ni mensajes arbitrarios. La eliminación de certificados inserta `CertificateFileCleanupEvent` en la misma transacción que elimina su fila; un worker con lease, fencing, reintentos acotados y dead-letter elimina el archivo de forma idempotente. Para prevenir huérfanos en eliminaciones directas/de cascada, la relación Usuario→Perfil profesional y Perfil→Certificado ahora usa `RESTRICT`; solo se podrá borrar perfil/usuario tras retirar explícitamente certificados mediante el flujo que encola cada archivo. La migración `20261203100000_restrict_profile_certificate_cascade` cambia ambas FKs dentro de una transacción explícita. Las integraciones opt-in `certificate-cascade-restrictions.postgres.integration.test.ts` y `certificate-file-cleanup.postgres.integration.test.ts` usan el guard compartido; la segunda comprueba el ciclo durable DB→archivo usando el root configurado y una instancia nueva del adaptador (simulación local de reinicio). Requieren URL/host/base de test aislados; el 2026-12-03 ambas integraciones PostgreSQL pasaron como parte de 16/16 pruebas dirigidas. La prueba de cleanup valida PostgreSQL→filesystem local tras reinicializar el adaptador; no valida persistencia de Render. El owner acepta uploads sintéticos efímeros y volverlos a subir, por lo que el disk de pago no bloquea este alcance.

**Alcance excluido:** no se añadió un adaptador cloud ni objeto privado tenant-scoped porque no existe tal recurso en el modelo actual. Los certificados siguen siendo archivos privados de usuario. Los períodos de retención existentes son de portafolio; no implican aprobación Legal/Privacidad para producción comercial con datos reales.

**Comportamiento aceptado para el deploy de portafolio:** el backend escribe uploads en filesystem. El owner no contratará el persistent disk de Render; acepta que los archivos sintéticos desaparezcan tras ciertos redeploys/restores y volver a cargarlos desde fixtures. Por tanto, storage persistente no es gate de cierre para este alcance. No usar uploads efímeros para datos reales o producción comercial.

## Retención y ciclo de vida de datos

Crear un inventario por bounded context y clase de dato antes de diseñar migraciones. Para cada clase se debe registrar:

| Atributo | Definición necesaria |
|---|---|
| Owner | Contexto responsable y autoridad sobre el registro |
| Finalidad | Uso operativo/comercial y consumidores |
| Alcance | Tenant, usuario, profesional, guest o plataforma |
| Inicio del plazo | Evento de negocio inequívoco y zona horaria |
| Elegibilidad | Regla determinista, incluyendo dependencias e integridad histórica |
| Hold | Quién puede crearlo/retirarlo, motivo, evidencia y auditoría |
| Acción | Borrado, anonimización o conservación; campos exactos afectados |
| Recuperación | Backups, restauración, re-aplicación de holds y ventana de expiración |

No tratar `onDelete`, cascades, cron existente ni ausencia de actividad como política de retención. No borrar datos financieros, clínicos, historial de citas o auditoría por una regla genérica. Si Legal/Privacidad no aprueba finalidad, plazo, solicitudes de derechos y tratamiento de backups, la retención automática queda deshabilitada.

Los jobs de retención deben seleccionar lotes de forma concurrente segura, tener clave de ejecución e idempotencia, registrar contadores y resultado, permitir pausa/reanudación y no procesar registros bajo hold. Las fallas deben quedar visibles y recuperables; una corrida parcial nunca se reporta como purga completa.

## Auditoría administrativa

Separar auditoría de negocio de logs técnicos. Para las acciones sensibles acordadas, la entrada append-only registra actor (usuario o sistema), tenant cuando aplique, acción, agregado/identificador, fecha, motivo, resultado y correlación. `before/after` se limita a campos necesarios; no copiar comentarios de Review, datos clínicos, tokens ni credenciales. Lectura, exportación, retención y purga de auditoría también requieren permisos y trazabilidad.

La retención de auditoría debe declararse por clase y estar respaldada por una decisión de owner y revisión cualificada; no heredar plazos de otra fase como regla global de SaaS.

## Storage tenant-aware

Reutilizar `StoragePort` del contexto dueño. El contrato de infraestructura puede recibir una referencia de storage y contexto autorizado, pero no filtra la política al dominio. Un objeto privado se identifica por una key interna no controlable por el cliente y por su metadata de ownership; el prefijo tenant ayuda a particionar y operar, pero no es control de acceso.

Invariantes:

- Resolver tenant y propietario en el caso de uso antes de subir, leer, firmar URL o eliminar.
- No aceptar paths, bucket names ni tenant prefixes arbitrarios del cliente.
- Validar pertenencia antes de emitir URL temporal; no exponer bucket privado ni convertir objetos privados en públicos por conveniencia.
- Registrar metadata mínima de object ID, tenant, agregado owner, tipo, checksum/tamaño y lifecycle, sin guardar secretos del proveedor.
- Borrados coordinados mediante evento durable/idempotente cuando DB y storage no comparten transacción; reconciliar objetos huérfanos con modo report-only primero.
- Acordar expiración de URLs, límites/tipos de archivo, cifrado, backup y restauración del catálogo de metadata.

Los adaptadores local y cloud deben cumplir el mismo port; pruebas de contrato no deben depender de un proveedor externo.

## Gate específico: purga de auditoría de Fase 9

La excepción aceptada en [FASE9_REVIEWS_PREFERENCES/04-MIGRACION-PRUEBAS-CIERRE.md](../FASE9_REVIEWS_PREFERENCES/04-MIGRACION-PRUEBAS-CIERRE.md) sigue abierta. No conectar ni habilitar el worker. En una base aislada y con datos sintéticos, la futura verificación debe demostrar como mínimo:

1. La aplicación no puede asumir roles del purger ni ejecutar su función.
2. El login del worker es distinto del rol propietario de la función y solo tiene `EXECUTE` en la operación prevista.
3. Solo se purgan digests vencidos; filas vigentes, bajo hold o fuera de scope permanecen intactas.
4. Duplicados, concurrencia, timeout y reintento no purgan filas adicionales ni producen éxito falso.
5. Se valida el login/configuración de worker real, ACL, RLS, `session_user/current_user` y el comportamiento después de restauración.

La prueba y revisión independiente son gates separados. Mantener el worker de purga deshabilitado y usar solo datos sintéticos.
