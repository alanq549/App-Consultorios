# Fase 10 — Registro de decisiones

## Estado

**D10-1..D10-12 APROBADAS POR EL OWNER el 2026-12-02, según las propuestas registradas.** Gates técnicos y alcance local de Misiones 1–3 están registrados en sus planos; Misión 4 reúne evidencia y gates de cierre. La aprobación de decisiones no sustituye migración verificada, pruebas de integración/restauración ni revisión independiente. El owner autorizó usar/resetear las bases del proyecto de portafolio y prevé desplegarlo en Neon/Render sin pacientes ni operación comercial. Aclaró que no compartió valores de credenciales ni los subió a Git; no hay rotación pendiente por una exposición inexistente. Esto no habilita la purga de Fase 9.

## Decisiones aprobadas

| ID | Propuesta | Invariante / alcance | Estado |
|---|---|---|---|
| D10-1 | Reutilizar el modelo de Tenancy de Fase 3; no introducir un segundo tenant resolver. | Operación tenant-scoped requiere tenant activo, actor autenticado y membership válida, excepto superficies públicas explícitamente diseñadas. No se asigna tenant por defecto. | Aprobada por owner — 2026-12-02 |
| D10-2 | Aplicar autorización en el caso de uso y en el acceso a datos. | Cada lectura/escritura protegida filtra por tenant y ownership del recurso en la misma operación lógica; `ADMIN` global no omite esas comprobaciones. | Aprobada por owner — 2026-12-02 |
| D10-3 | Todo job tenant-bound lleva tenant ID de origen persistido y validado. | Falta, inconsistencia o mismatch de tenant no se interpreta como global: el job falla de forma observable, queda recuperable/aislado y genera alerta. | Aprobada por owner — 2026-12-02 |
| D10-4 | Reutilizar outbox y workers existentes cuando cumplan el contrato; ampliar solo mediante ports y cambios aditivos. | Persistencia de negocio y evento durable es atómica; entrega/reintento es idempotente y recuperable. No se introduce un segundo mecanismo de outbox para el mismo evento. | Aprobada por owner — 2026-12-02 |
| D10-5 | Todo objeto privado tiene ownership verificable antes de leer, escribir, generar URL o borrar. | La key/nombre de objeto no es autorización; tenant y propietario se resuelven desde datos confiables, no desde un path enviado por el cliente. | Aprobada por owner — 2026-12-02 |
| D10-6 | Retención se define por clase de dato y finalidad; no se infiere de `onDelete`. | Cada política documenta evento inicial del plazo, elegibilidad, hold, autoridad, auditoría y respaldo. Sin regla aprobada, no ejecutar borrado automático. | Aprobada por owner — 2026-12-02 |
| D10-7 | Operaciones administrativas sensibles generan auditoría append-only. | Registrar actor/sistema, tenant cuando aplique, acción, objetivo, instante, motivo y resultado; no copiar secretos ni contenido sensible innecesario. | Aprobada por owner — 2026-12-02 |
| D10-8 | Límites por plan son política comercial explícita, separada de autorización. | Definir recurso, unidad, periodo, concurrencia, comportamiento al alcanzar el límite y tratamiento de cambios de plan antes de implementarlos. No asumir cuotas ni bypass. | Aprobada por owner — 2026-12-02 |
| D10-9 | Logs y trazas incluyen contexto tenant seguro; métricas evitan cardinalidad ilimitada. | Contexto derivado de fuente confiable y propagado en procesos; redacción de PII, tokens, secretos y payloads clínicos. Métrica granular por tenant requiere revisión de cardinalidad y privacidad. | Aprobada por owner — 2026-12-02 |
| D10-10 | La estrategia de backup/restore tiene objetivos aprobados y prueba documentada. | Owner define RPO/RTO, alcance, cifrado, acceso y expiración; la restauración se verifica en staging aislado, no se presume por existir backups. | Aprobada por owner — 2026-12-02 |
| D10-11 | Migraciones y workers se despliegan con rollout reversible y controles operativos. | Expand/backfill/validate/contract para cambios incompatibles; kill switch y runbook de recuperación cuando corresponda; no purgar ni retirar compatibilidad sin evidencia. | Aprobada por owner — 2026-12-02 |
| D10-12 | Secretos y credenciales se gestionan fuera del repositorio con rotación/revocación documentadas. | No registrar valores en documentación, logs, commits ni chat. Acceso mínimo y separación de credenciales de app/worker. No se requiere rotación sin evidencia de exposición. | Aprobada por owner — 2026-12-02 |

## Aprobación del owner

| Decisión | Misión principal | Owner | Fecha | Resultado / alternativa | Evidencia |
|---|---|---|---|---|---|
| D10-1 | 1 | Usuario solicitante | 2026-12-02 | Aprobada según propuesta | Mensaje del owner: “apruebo las 12” |
| D10-2 | 1 | Usuario solicitante | 2026-12-02 | Aprobada según propuesta | Mensaje del owner: “apruebo las 12” |
| D10-3 | 1 | Usuario solicitante | 2026-12-02 | Aprobada según propuesta | Mensaje del owner: “apruebo las 12” |
| D10-4 | 1 | Usuario solicitante | 2026-12-02 | Aprobada según propuesta | Mensaje del owner: “apruebo las 12” |
| D10-5 | 2 | Usuario solicitante | 2026-12-02 | Aprobada según propuesta | Mensaje del owner: “apruebo las 12” |
| D10-6 | 2 | Usuario solicitante | 2026-12-02 | Aprobada según propuesta | Mensaje del owner: “apruebo las 12” |
| D10-7 | 2 | Usuario solicitante | 2026-12-02 | Aprobada según propuesta | Mensaje del owner: “apruebo las 12” |
| D10-8 | 3 | Usuario solicitante | 2026-12-02 | Aprobada según propuesta | Mensaje del owner: “apruebo las 12” |
| D10-9 | 1 / 3 | Usuario solicitante | 2026-12-02 | Aprobada según propuesta | Mensaje del owner: “apruebo las 12” |
| D10-10 | 3 | Usuario solicitante | 2026-12-02 | Aprobada según propuesta | Mensaje del owner: “apruebo las 12” |
| D10-11 | 1 / 3 | Usuario solicitante | 2026-12-02 | Aprobada según propuesta | Mensaje del owner: “apruebo las 12” |
| D10-12 | 3 | Usuario solicitante | 2026-12-02 | Aprobada según propuesta | Mensaje del owner: “apruebo las 12” |

Una decisión compartida debe aprobarse antes de iniciar cualquier misión que la requiera. La misión de integración/cierre necesita resolver todas las decisiones pertinentes al alcance implementado; esto no impide implementar antes una misión independiente aprobada.

Las decisiones D10-6, D10-7 y D10-10 no sustituyen revisión cualificada de Legal/Privacidad ni fijan obligaciones legales. Las decisiones D10-3, D10-4 y D10-11 no autorizan por sí solas a habilitar el worker de purga de Fase 9.
