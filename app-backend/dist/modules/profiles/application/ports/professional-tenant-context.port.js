"use strict";
/// ARCHIVO: src/modules/profiles/application/ports/professional-tenant-context.port.ts
/// Contrato público de Profiles que resuelve el contexto de escritura de un profesional en un
/// tenant (Fase 5 - Misión 4, D4).
///
/// Agrupa las tres condiciones que Catalog evalúa antes de mutar una oferta reservable: el estado
/// del perfil profesional, la membresía activa del usuario en el tenant y la afiliación activa del
/// profesional. Todas proceden de datos propiedad de Profiles, por eso se exponen desde aquí y no
/// se consultan desde Catalog.
Object.defineProperty(exports, "__esModule", { value: true });
