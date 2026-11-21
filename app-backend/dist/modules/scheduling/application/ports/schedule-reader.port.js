"use strict";
/// ARCHIVO: src/modules/scheduling/application/ports/schedule-reader.port.ts
/// Puerto de lectura de la agenda semanal (contexto Scheduling).
///
/// La consulta es **por perfil** (agenda global, D0-3), nunca por tenant: el aislamiento por
/// tenant se aplica antes, en el caso de uso, mediante la afiliación ACTIVE del profesional. Así
/// la persistencia permanece tenant-neutral y la capa de aplicación decide la visibilidad.
Object.defineProperty(exports, "__esModule", { value: true });
