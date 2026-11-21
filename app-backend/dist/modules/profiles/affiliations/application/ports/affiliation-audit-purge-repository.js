"use strict";
/// ARCHIVO: src/modules/profiles/affiliations/application/ports/affiliation-audit-purge-repository.ts
/// Puerto de salida para la purga física de eventos de auditoría vencidos (C2).
///
/// Propósito: Separar la operación destructiva de retención de auditoría del puerto
/// append-only `AffiliationAuditRepository`. La purga es una operación de mantenimiento
/// controlada e idempotente: elimina únicamente eventos que superaron el plazo de retención
/// y que **no** están protegidos por ninguna retención (Audit Hold) vigente.
///
/// Reglas:
/// - Un evento es elegible si `createdAt` es estrictamente anterior al corte de retención.
/// - Un evento protegido por una retención vigente (tenant, afiliación o evento) nunca se purga.
/// - La purga se ejecuta por tenant y por lote: es idempotente y puede repetirse para drenar
///   el remanente sin efectos adicionales.
Object.defineProperty(exports, "__esModule", { value: true });
