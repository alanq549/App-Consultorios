"use strict";
/// ARCHIVO: src/modules/scheduling/domain/schedule-block.ts
/// Modelo de lectura del bloque semanal de la agenda (contexto Scheduling).
///
/// La agenda es **profile-owned y tenant-neutral** (Fase 3 E / D0-3): un bloque pertenece
/// exclusivamente a un `ProfessionalProfile` y **nunca** almacena `tenantId` ni `affiliationId`.
/// La visibilidad por tenant se resuelve por la afiliación ACTIVE del profesional, fuera de este
/// modelo; el tenant habilita la proyección, no la altera ni la clona.
Object.defineProperty(exports, "__esModule", { value: true });
exports.MINUTES_PER_DAY = exports.SLOT_MINUTES = exports.ISO_DAY_MAX = exports.ISO_DAY_MIN = void 0;
/// D0-2: día de la semana en convención ISO `1=lunes … 7=domingo`.
exports.ISO_DAY_MIN = 1;
exports.ISO_DAY_MAX = 7;
/// Incremento de slot de la agenda (D0-7): los límites del bloque son múltiplos de 15 min.
exports.SLOT_MINUTES = 15;
/// Minutos de un día completo.
exports.MINUTES_PER_DAY = 1440;
