"use strict";
/// ARCHIVO: src/modules/catalog/infrastructure/legacy/offer-affiliation-backfill.ts
/// Inventario, dry-run y aplicación del backfill de ofertas legacy a su afiliación (D8, Misión 3).
///
/// Etapa 1–3 de D8:
///   1. Inventario: audita todas las filas de `Service` y las afiliaciones **activas** de sus
///      respectivos profesionales.
///   2. Clasificación unívoco vs ambiguo (delegada a `offer-affiliation-mapping.ts`).
///   3. Aplicación: solo tras aprobación humana del reporte. Es idempotente y rechaza cualquier
///      entrada que no corresponda a una afiliación activa del mismo profesional, de modo que
///      nunca se asigna un tenant por defecto.
///
/// Uso (dry-run, por defecto — no escribe nada):
///   npx ts-node-dev --files -r dotenv/config -r tsconfig-paths/register \
///     src/modules/catalog/infrastructure/legacy/offer-affiliation-backfill.ts
///
/// Uso (aplicar un mapping ya aprobado):
///   ... offer-affiliation-backfill.ts --apply ./mapping-aprobado.json
/// El archivo de mapping es un JSON: [{ "serviceId": 12, "affiliationId": 3 }, ...]
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildOfferAffiliationInventory = buildOfferAffiliationInventory;
exports.applyOfferAffiliationMappingEntries = applyOfferAffiliationMappingEntries;
const node_fs_1 = require("node:fs");
const prisma_1 = __importDefault(require("../../../../src/shared/database/prisma"));
const safe_operational_error_code_1 = require("@/shared/observability/safe-operational-error-code");
const offer_affiliation_mapping_1 = require("./offer-affiliation-mapping");
/**
 * Construye el reporte de dry-run: lee todas las ofertas, las afiliaciones activas de sus
 * profesionales y el propietario de la afiliación ya referenciada por cada fila; luego clasifica
 * cada oferta. No escribe en la base de datos.
 */
async function buildOfferAffiliationInventory(db = prisma_1.default) {
    const services = await db.service.findMany({
        select: { id: true, name: true, profileId: true, affiliationId: true },
        orderBy: { id: "asc" },
    });
    const profileIds = Array.from(new Set(services.map((service) => service.profileId)));
    const activeAffiliations = profileIds.length
        ? await db.professionalTenantAffiliation.findMany({
            where: {
                professionalProfileId: { in: profileIds },
                status: "ACTIVE",
            },
            select: { id: true, tenantId: true, professionalProfileId: true },
            orderBy: { id: "asc" },
        })
        : [];
    const candidatesByProfile = new Map();
    for (const affiliation of activeAffiliations) {
        const candidates = candidatesByProfile.get(affiliation.professionalProfileId) ?? [];
        candidates.push({ affiliationId: affiliation.id, tenantId: affiliation.tenantId });
        candidatesByProfile.set(affiliation.professionalProfileId, candidates);
    }
    // Afiliaciones ya referenciadas por ofertas: se resuelven sin filtrar por estado ni por
    // profesional, de forma que el propietario real se pueda comparar y detectar vínculos cruzados.
    const referencedAffiliationIds = Array.from(new Set(services
        .map((service) => service.affiliationId)
        .filter((id) => id !== null)));
    const referencedAffiliations = referencedAffiliationIds.length
        ? await db.professionalTenantAffiliation.findMany({
            where: { id: { in: referencedAffiliationIds } },
            select: { id: true, professionalProfileId: true },
        })
        : [];
    const referencedAffiliationById = new Map(referencedAffiliations.map((affiliation) => [affiliation.id, affiliation.professionalProfileId]));
    const decisions = services.map((service) => {
        const ownerProfileId = service.affiliationId === null
            ? undefined
            : referencedAffiliationById.get(service.affiliationId);
        const currentAffiliation = service.affiliationId !== null && ownerProfileId !== undefined
            ? { affiliationId: service.affiliationId, professionalProfileId: ownerProfileId }
            : null;
        return (0, offer_affiliation_mapping_1.classifyOfferAffiliationMapping)(service, candidatesByProfile.get(service.profileId) ?? [], currentAffiliation);
    });
    return { decisions, summary: (0, offer_affiliation_mapping_1.summarizeOfferAffiliationInventory)(decisions) };
}
/**
 * Aplica mappings aprobados. Antes de escribir, cada entrada se valida contra la base:
 *   - la oferta debe existir;
 *   - la afiliación debe existir y estar `ACTIVE`;
 *   - la afiliación debe pertenecer al mismo profesional que la oferta.
 * Las entradas que fallan se rechazan sin escribir. La escritura usa `updateMany` condicionado a
 * `affiliationId: null`, por lo que reejecutar un mapping ya aplicado no lo sobrescribe
 * (idempotencia) ni reasigna ofertas ya vinculadas.
 */
async function applyOfferAffiliationMappingEntries(entries, db = prisma_1.default) {
    const result = {
        applied: 0,
        skipped: 0,
        rejected: [],
    };
    for (const entry of entries) {
        const service = await db.service.findUnique({
            where: { id: entry.serviceId },
            select: { id: true, profileId: true, affiliationId: true },
        });
        if (!service) {
            result.rejected.push({
                serviceId: entry.serviceId,
                reason: "La oferta no existe.",
            });
            continue;
        }
        if (service.affiliationId !== null) {
            result.skipped += 1;
            continue;
        }
        const affiliation = await db.professionalTenantAffiliation.findUnique({
            where: { id: entry.affiliationId },
            select: { id: true, professionalProfileId: true, status: true },
        });
        if (!affiliation) {
            result.rejected.push({
                serviceId: entry.serviceId,
                reason: `La afiliación ${entry.affiliationId} no existe.`,
            });
            continue;
        }
        if (affiliation.status !== "ACTIVE") {
            result.rejected.push({
                serviceId: entry.serviceId,
                reason: `La afiliación ${entry.affiliationId} no está ACTIVE (estado actual: ${affiliation.status}).`,
            });
            continue;
        }
        if (affiliation.professionalProfileId !== service.profileId) {
            result.rejected.push({
                serviceId: entry.serviceId,
                reason: `La afiliación ${entry.affiliationId} pertenece a otro profesional.`,
            });
            continue;
        }
        const update = await db.service.updateMany({
            where: { id: entry.serviceId, affiliationId: null },
            data: { affiliationId: entry.affiliationId },
        });
        if (update.count === 1) {
            result.applied += 1;
        }
        else {
            result.skipped += 1;
        }
    }
    return result;
}
function printInventory(report) {
    const { summary } = report;
    console.log("── Dry-run: inventario de ofertas legacy → afiliación (D8) ──");
    console.log(`Total de ofertas auditadas: ${summary.services}`);
    console.log(`  · Se mapearán (afiliación activa única): ${summary.unique}`);
    console.log(`  · Ya vinculadas (se omiten):             ${summary.alreadyMapped}`);
    console.log(`  · Ambiguas (varias afiliaciones):        ${summary.ambiguous}`);
    console.log(`  · Huérfanas (sin afiliación activa):     ${summary.orphan}`);
    console.log(`  · Inconsistentes (otro profesional):     ${summary.inconsistent}`);
    console.log(`  · Requieren decisión humana:             ${summary.requiresHumanDecision}`);
    console.log("");
    console.log("No se escribió nada. Para aplicar, genere un mapping aprobado y use --apply.");
    const inconsistencies = report.decisions.filter((decision) => decision.kind === "INCONSISTENT");
    if (inconsistencies.length > 0) {
        console.log("");
        console.log("Errores: ofertas vinculadas a una afiliación que no pertenece a su profesional:");
        for (const decision of inconsistencies) {
            console.log(`  · servicio ${decision.serviceId} ("${decision.serviceName}", profesional ${decision.profileId}): ${decision.reason}`);
        }
    }
    const humanDecisions = report.decisions.filter((decision) => decision.kind === "AMBIGUOUS" || decision.kind === "ORPHAN");
    if (humanDecisions.length > 0) {
        console.log("");
        console.log("Ofertas que requieren decisión humana:");
        for (const decision of humanDecisions) {
            console.log(`  · servicio ${decision.serviceId} ("${decision.serviceName}", profesional ${decision.profileId}): ${decision.reason}`);
        }
    }
}
async function main() {
    const args = process.argv.slice(2);
    const applyIndex = args.indexOf("--apply");
    if (applyIndex === -1) {
        const report = await buildOfferAffiliationInventory();
        printInventory(report);
        return;
    }
    const mappingPath = args[applyIndex + 1];
    if (!mappingPath) {
        throw new Error('Uso: --apply <ruta-mapping.json>, con [{ "serviceId": number, "affiliationId": number }]');
    }
    const entries = JSON.parse((0, node_fs_1.readFileSync)(mappingPath, "utf8"));
    const result = await applyOfferAffiliationMappingEntries(entries);
    console.log("── Backfill aplicado ──");
    console.log(`Aplicados: ${result.applied}`);
    console.log(`Omitidos (ya vinculados): ${result.skipped}`);
    console.log(`Rechazados: ${result.rejected.length}`);
    for (const rejection of result.rejected) {
        console.log(`  · servicio ${rejection.serviceId}: ${rejection.reason}`);
    }
}
if (require.main === module) {
    main()
        .catch((error) => {
        console.error("[offer-affiliation-backfill] failed", {
            code: (0, safe_operational_error_code_1.safeOperationalErrorCode)(error, "UNKNOWN_OFFER_BACKFILL_ERROR"),
        });
        process.exitCode = 1;
    })
        .finally(() => {
        void prisma_1.default.$disconnect();
    });
}
