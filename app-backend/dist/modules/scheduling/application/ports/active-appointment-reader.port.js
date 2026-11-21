"use strict";
/// ARCHIVO: src/modules/scheduling/application/ports/active-appointment-reader.port.ts
/// Puerto de consulta del impacto de la agenda sobre las citas (contexto Scheduling, Fase 6 Misión 3).
///
/// Scheduling consulta las citas a través de este contrato y **no** importa el repositorio Prisma de
/// Appointments: la frontera entre contextos se mantiene por puertos. La consulta es por profesional
/// (agenda global, D0-3), nunca por tenant.
Object.defineProperty(exports, "__esModule", { value: true });
