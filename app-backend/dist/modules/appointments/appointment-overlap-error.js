"use strict";
/// ARCHIVO: src/modules/appointments/appointment-overlap-error.ts
/// Detecta la violación de la constraint de exclusión de citas (D0-5, Fase 6 / Misión 5).
///
/// La garantía final de no solapamiento es la constraint PostgreSQL
/// `Appointment_no_overlap_per_professional` (`EXCLUDE USING gist`, SQLSTATE `23P01`
/// `exclusion_violation`). La validación de dominio (`validateOverlap`) da una respuesta clara en el
/// caso normal, pero la constraint es la autoridad: si dos escrituras concurrentes se cuelan entre
/// la validación y el `INSERT`, el motor las rechaza y aquí se traduce a un conflicto controlado
/// (HTTP 409) en lugar de un 500.
///
/// Prisma no expone un código dedicado para `EXCLUDE`; según la versión y la ruta (modelo o SQL
/// crudo) lo reporta como `P2004` (constraint) o `P2010` (raw). Por eso se inspeccionan tanto el
/// nombre de la constraint como el SQLSTATE, sin asumir un único formato.
Object.defineProperty(exports, "__esModule", { value: true });
exports.isAppointmentOverlapViolation = isAppointmentOverlapViolation;
const OVERLAP_CONSTRAINT_NAME = "Appointment_no_overlap_per_professional";
const EXCLUSION_VIOLATION_SQLSTATE = "23P01";
/// ¿El error corresponde a una violación de la exclusión de citas por profesional?
function isAppointmentOverlapViolation(error) {
    if (typeof error !== "object" || error === null) {
        return false;
    }
    const err = error;
    if (err.meta?.code === EXCLUSION_VIOLATION_SQLSTATE) {
        return true;
    }
    const haystacks = [err.message, err.meta?.message, err.meta?.database_error];
    return haystacks.some((text) => typeof text === "string" &&
        (text.includes(OVERLAP_CONSTRAINT_NAME) ||
            text.includes(EXCLUSION_VIOLATION_SQLSTATE)));
}
