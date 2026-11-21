"use strict";
/// ARCHIVO: src/modules/profiles/affiliations/application/ports/affiliation-unit-of-work.ts
/// Puerto de la capa de aplicación que abstrae el patrón Unit of Work (Unidad de Trabajo) para operaciones transaccionales.
///
/// Propósito: Definir un contrato atómico e inyectable que agrupa los repositorios del módulo de afiliaciones
/// bajo una misma transacción de base de datos. Garantiza consistencia ACID al ejecutar operaciones compuestas
/// (afiliación, revisiones y auditoría), asegurando que si alguna falla, todo se revierta (rollback) automáticamente.
Object.defineProperty(exports, "__esModule", { value: true });
