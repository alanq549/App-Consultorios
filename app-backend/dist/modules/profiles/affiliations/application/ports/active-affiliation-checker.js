"use strict";
/// ARCHIVO: src/modules/profiles/affiliations/application/ports/active-affiliation-checker.ts
/// Puerto para verificar la afiliación activa de un perfil profesional dentro de un tenant.
///
/// Propósito: permitir que las superficies operativas (catálogo, agenda, citas) deriven su
/// alcance multi-tenant sin denormalizar `tenantId` en sus tablas. Un recurso operativo es
/// visible en un tenant sólo si el perfil profesional al que pertenece mantiene una afiliación
/// ACTIVE en ese tenant, y ese tenant está ACTIVE. La fuente de verdad de la pertenencia es
/// `ProfessionalTenantAffiliation`, ya utilizada por el directorio público (Slice A).
Object.defineProperty(exports, "__esModule", { value: true });
