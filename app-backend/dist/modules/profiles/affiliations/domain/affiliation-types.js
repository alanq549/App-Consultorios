"use strict";
/// ARCHIVO: src/modules/profiles/affiliations/domain/affiliation-types.ts
/// 
/// Propósito: Definición centralizada de tipos, constantes y estructuras de autoridad del dominio de Afiliaciones.
/// 
/// Responsabilidades:
/// - Definir las máquinas de estado para el ciclo de vida de la afiliación y sus revisiones de contenido.
/// - Enumerar los eventos auditables (acciones) registrados en la bitácora del sistema.
/// - Modelar la autoridad explícita del actor (SELF vs OWNER) para garantizar el control de acceso en transiciones sensibles.
/// - Proveer las interfaces de contexto necesarias para validar transiciones y revisiones.
Object.defineProperty(exports, "__esModule", { value: true });
exports.AFFILIATION_AUDIT_ACTIONS = exports.REVISION_STATUSES = exports.AFFILIATION_STATUSES = exports.SOCIAL_TYPES = void 0;
/**
 * Plataformas externas admitidas por el dominio de afiliaciones.
 */
exports.SOCIAL_TYPES = [
    "FACEBOOK",
    "INSTAGRAM",
    "LINKEDIN",
    "WEBSITE",
];
/**
 * Estados del ciclo de vida global de una afiliación en el sistema.
 */
exports.AFFILIATION_STATUSES = [
    "PENDING_REVIEW", // Afiliación solicitada, pendiente de evaluación
    "ACTIVE", // Afiliación aprobada y activa
    "REJECTED", // Solicitud de afiliación rechazada
    "SUSPENDED", // Afiliación pausada temporalmente por administración
    "WITHDRAWN", // Afiliación retirada por el profesional o el propietario
];
/**
 * Estados del ciclo de vida de una propuesta de contenido/revisión.
 */
exports.REVISION_STATUSES = [
    "PENDING_REVIEW", // Contenido propuesto pendiente de revisión
    "APPROVED", // Contenido aprobado y publicado
    "REJECTED", // Contenido rechazado por observaciones
    "SUPERSEDED", // Contenido reemplazado por una versión posterior
];
/**
 * Catálogo de acciones registrables en el historial de auditoría del dominio.
 */
exports.AFFILIATION_AUDIT_ACTIONS = [
    "APPLY", // Solicitud inicial de afiliación
    "SUBMIT_CONTENT", // Envío de propuesta de contenido
    "SUPERSEDE_CONTENT", // Anulación/remplazo de contenido previo
    "APPROVE_AFFILIATION", // Aprobación global de la afiliación
    "REJECT_AFFILIATION", // Rechazo global de la afiliación
    "APPROVE_CONTENT", // Aprobación de un bloque de contenido
    "REJECT_CONTENT", // Rechazo de un bloque de contenido
    "SUSPEND", // Suspensión administrativa
    "REACTIVATE", // Reactivación de una afiliación suspendida
    "WITHDRAW", // Retiro voluntario o administrativo
    "REOPEN", // Reapertura de proceso
    "BACKFILL", // Carga masiva o migración histórica
];
