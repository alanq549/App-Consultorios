"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.validateUpdateIntentStatusInput = validateUpdateIntentStatusInput;
/**
 * Validación runtime requerida para el adaptador de persistencia CAS:
 * Verifica que cuando la transición proviene de RECONCILIATION_REQUIRED hacia RESOLVED,
 * la evidencia exista y su contenido trim no esté vacío.
 */
function validateUpdateIntentStatusInput(input) {
    if (input.expectedStatus === "RECONCILIATION_REQUIRED") {
        if (!input.evidence || typeof input.evidence !== "string" || input.evidence.trim().length === 0) {
            throw new Error("La evidencia operativa es obligatoria y no puede estar vacía al resolver un PaymentIntent desde RECONCILIATION_REQUIRED");
        }
    }
}
