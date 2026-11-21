"use strict";
/// ARCHIVO: src/modules/profiles/affiliations/application/ports/affiliation-audit-hold-repository.ts
/// Propósito: Puerto de salida para la gestión de retenciones de auditoría (Audit Hold) que
/// suspenden temporalmente la purga física de eventos de auditoría de afiliaciones.
///
/// Nota de responsabilidades:
/// El adaptador de infraestructura es responsable de la persistencia y de las operaciones
/// atómicas (liberación condicional). Las reglas de validación del alcance y de consistencia
/// entre tenant, afiliación y evento pertenecen a la capa de aplicación.
Object.defineProperty(exports, "__esModule", { value: true });
