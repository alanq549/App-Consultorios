"use strict";
/// ARCHIVO: src/modules/profiles/affiliations/application/use-cases/purge-affiliation-audit.use-case.ts
/// Caso de uso C2: purga controlada de auditoría de afiliaciones vencida por retención.
///
/// Reglas aplicadas:
/// - La retención por defecto es de 24 meses desde `createdAt` (política de portafolio).
/// - La purga es una operación de mantenimiento explícita: no hay cron automático. El operador
///   la invoca por tenant y decide si ejecutar en seco (`dryRun`) o aplicar los cambios.
/// - Es idempotente: repetir la ejecución sólo elimina lo que siga siendo elegible.
/// - Nunca elimina eventos protegidos por una retención vigente: esa decisión la garantiza el
///   repositorio, que evalúa los holds con la misma semántica que `isEventOnHold`.
/// - Los instantes (`now`) y el lote (`batchSize`) son inyectables para que la operación sea
///   determinista y observable.
Object.defineProperty(exports, "__esModule", { value: true });
exports.PurgeAffiliationAuditUseCase = exports.DEFAULT_PURGE_BATCH_SIZE = exports.AUDIT_RETENTION_MONTHS = void 0;
const affiliation_errors_1 = require("../../domain/affiliation-errors");
/// Plazo de retención de auditoría por defecto, en meses desde `createdAt`.
exports.AUDIT_RETENTION_MONTHS = 24;
/// Tamaño de lote por defecto: acota la duración de una ejecución.
exports.DEFAULT_PURGE_BATCH_SIZE = 500;
/**
 * Resta meses a una fecha manteniendo la hora UTC.
 */
function subtractMonths(date, months) {
    const result = new Date(date.getTime());
    result.setUTCMonth(result.getUTCMonth() - months);
    return result;
}
/**
 * Caso de uso de purga física de auditoría vencida.
 */
class PurgeAffiliationAuditUseCase {
    constructor(purgeRepository) {
        this.purgeRepository = purgeRepository;
    }
    async execute(input) {
        // 1. Validación de la política antes de tocar la base de datos: una política inválida
        //    (plazo o lote no positivos) podría eliminar auditoría sin respetar la retención.
        const retentionMonths = input.retentionMonths ?? exports.AUDIT_RETENTION_MONTHS;
        if (!Number.isInteger(retentionMonths) || retentionMonths <= 0) {
            throw new affiliation_errors_1.InvalidRetentionPolicyError(`El plazo de retención debe ser un entero positivo de meses (recibido: ${retentionMonths})`);
        }
        const batchSize = input.batchSize ?? exports.DEFAULT_PURGE_BATCH_SIZE;
        if (!Number.isInteger(batchSize) || batchSize <= 0) {
            throw new affiliation_errors_1.InvalidRetentionPolicyError(`El tamaño de lote debe ser un entero positivo (recibido: ${batchSize})`);
        }
        const now = input.now ?? new Date();
        const cutoff = subtractMonths(now, retentionMonths);
        const dryRun = input.dryRun ?? false;
        const purgeInput = {
            tenantId: input.tenantId,
            createdBefore: cutoff,
            at: now,
            limit: batchSize,
        };
        // 2. Conteo previo: reporta el remanente elegible, incluso cuando el lote no lo drena todo.
        const purgeable = await this.purgeRepository.countPurgeable(purgeInput);
        // 3. Aplicación: sólo si no es ejecución en seco.
        const purged = dryRun
            ? 0
            : await this.purgeRepository.purge(purgeInput);
        return {
            tenantId: input.tenantId,
            evaluatedAt: now,
            cutoff,
            retentionMonths,
            dryRun,
            purgeable,
            purged,
        };
    }
}
exports.PurgeAffiliationAuditUseCase = PurgeAffiliationAuditUseCase;
