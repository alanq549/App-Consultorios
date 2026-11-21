"use strict";
/// ARCHIVO: src/modules/profiles/affiliations/infrastructure/prisma/prisma-affiliation-repository.ts
/// Implementación basada en Prisma del puerto AffiliationRepository.
///
/// Propósito: Gestionar la persistencia y consultas del ciclo de vida de afiliaciones
/// de perfiles profesionales dentro de un tenant. Operaciones ejecutadas a través
/// de una transacción (Prisma.TransactionClient) inyectada por el Unit of Work.
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaAffiliationRepository = void 0;
const client_1 = require("@prisma/client");
/**
 * Selección explícita de los campos que el repositorio necesita.
 */
const affiliationSelect = {
    id: true,
    professionalProfileId: true,
    tenantId: true,
    status: true,
    createdAt: true,
    updatedAt: true,
};
/**
 * Convierte un estado perteneciente al dominio al enum utilizado por Prisma.
 *
 * El dominio no depende de Prisma, por eso la conversión se realiza aquí,
 * en infraestructura.
 */
function toPrismaAffiliationStatus(status) {
    switch (status) {
        case "PENDING_REVIEW":
            return client_1.ProfessionalAffiliationStatus.PENDING_REVIEW;
        case "ACTIVE":
            return client_1.ProfessionalAffiliationStatus.ACTIVE;
        case "REJECTED":
            return client_1.ProfessionalAffiliationStatus.REJECTED;
        case "SUSPENDED":
            return client_1.ProfessionalAffiliationStatus.SUSPENDED;
        case "WITHDRAWN":
            return client_1.ProfessionalAffiliationStatus.WITHDRAWN;
    }
}
/**
 * Convierte el enum de Prisma al estado perteneciente al dominio.
 *
 * De esta manera, el resto de la aplicación nunca recibe tipos de Prisma.
 */
function toDomainAffiliationStatus(status) {
    switch (status) {
        case client_1.ProfessionalAffiliationStatus.PENDING_REVIEW:
            return "PENDING_REVIEW";
        case client_1.ProfessionalAffiliationStatus.ACTIVE:
            return "ACTIVE";
        case client_1.ProfessionalAffiliationStatus.REJECTED:
            return "REJECTED";
        case client_1.ProfessionalAffiliationStatus.SUSPENDED:
            return "SUSPENDED";
        case client_1.ProfessionalAffiliationStatus.WITHDRAWN:
            return "WITHDRAWN";
    }
}
/**
 * Convierte un registro de Prisma al contrato definido por la aplicación.
 */
function toDomainRecord(record) {
    return {
        id: record.id,
        professionalProfileId: record.professionalProfileId,
        tenantId: record.tenantId,
        status: toDomainAffiliationStatus(record.status),
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
    };
}
/**
 * Repositorio de infraestructura que realiza operaciones CRUD y actualizaciones
 * condicionales de afiliaciones utilizando Prisma Client.
 */
class PrismaAffiliationRepository {
    constructor(
    /// Cliente de transacción local inyectado por el Unit of Work.
    tx) {
        this.tx = tx;
    }
    /// Busca una afiliación por su ID único filtrada por tenant para garantizar aislamiento de datos.
    async findById(tenantId, affiliationId) {
        const record = await this.tx.professionalTenantAffiliation.findFirst({
            where: {
                id: affiliationId,
                tenantId,
            },
            select: affiliationSelect,
        });
        return record ? toDomainRecord(record) : null;
    }
    /// Busca la afiliación existente entre un perfil profesional específico y un tenant
    /// mediante la clave única compuesta `professionalProfileId_tenantId`.
    async findByProfessionalProfileAndTenant(professionalProfileId, tenantId) {
        const record = await this.tx.professionalTenantAffiliation.findUnique({
            where: {
                professionalProfileId_tenantId: {
                    professionalProfileId,
                    tenantId,
                },
            },
            select: affiliationSelect,
        });
        return record ? toDomainRecord(record) : null;
    }
    /// Lista las afiliaciones de un tenant, con filtro opcional de status.
    async findByTenant(tenantId, filter) {
        const records = await this.tx.professionalTenantAffiliation.findMany({
            where: {
                tenantId,
                ...(filter?.status ? { status: toPrismaAffiliationStatus(filter.status) } : {}),
            },
            select: affiliationSelect,
            orderBy: { createdAt: "desc" },
        });
        return records.map(toDomainRecord);
    }
    /// Lista las afiliaciones de un perfil profesional across tenants.
    async findByProfessionalProfile(professionalProfileId) {
        const records = await this.tx.professionalTenantAffiliation.findMany({
            where: {
                professionalProfileId,
            },
            select: affiliationSelect,
            orderBy: { createdAt: "desc" },
        });
        return records.map(toDomainRecord);
    }
    /**
     * Bloquea la fila de la afiliación dentro de la transacción actual
     * mediante un bloqueo pesimista (`FOR UPDATE`) para serializar operaciones
     * sobre sus revisiones concurrentes.
     *
     * @param tenantId - Identificador único del tenant al que pertenece la afiliación.
     * @param affiliationId - Identificador único de la afiliación a bloquear.
     * @returns Devuelve `true` si la afiliación existe y se obtuvo el bloqueo; `false` si no existe dentro del tenant.
     *
     * @throws {Error} Si el cliente de base de datos (`this.tx`) no se ejecuta dentro de una transacción activa.
     */
    async lockForRevisionWorkflow(tenantId, affiliationId) {
        // Realiza una consulta directa con `FOR UPDATE` para garantizar concurrencia segura (row-level lock)
        const rows = await this.tx.$queryRaw `
      SELECT "id"
      FROM "ProfessionalTenantAffiliation"
      WHERE "id" = ${affiliationId}
      AND "tenantId" = ${tenantId}
      FOR UPDATE
`;
        // Si devuelve filas, la afiliación existe y ha sido bloqueada hasta el commit/rollback de la transacción
        return rows.length > 0;
    }
    /// Registra y persiste una nueva afiliación entre un perfil profesional y un tenant.
    async create(data) {
        const record = await this.tx.professionalTenantAffiliation.create({
            data: {
                professionalProfileId: data.professionalProfileId,
                tenantId: data.tenantId,
                status: toPrismaAffiliationStatus(data.status),
            },
            select: affiliationSelect,
        });
        return toDomainRecord(record);
    }
    /// Ejecuta una actualización condicional atómica del estado de la afiliación (concurrencia optimista).
    ///
    /// Solo actualiza el registro si su estado actual coincide exactamente con `expectedStatus`.
    /// Si no se realiza la actualización, verifica si el fallo fue por registro inexistente (`NOT_FOUND`)
    /// o por un conflicto de estado/desincronización (`STALE`).
    async updateStatusIfCurrent(tenantId, affiliationId, expectedStatus, nextStatus) {
        // Intentar actualización atómica basada en la condición del estado esperado.
        const result = await this.tx.professionalTenantAffiliation.updateMany({
            where: {
                id: affiliationId,
                tenantId,
                status: toPrismaAffiliationStatus(expectedStatus),
            },
            data: {
                status: toPrismaAffiliationStatus(nextStatus),
            },
        });
        // Si ningún registro fue actualizado, determinar la causa del fallo.
        if (result.count === 0) {
            const existing = await this.tx.professionalTenantAffiliation.findFirst({
                where: {
                    id: affiliationId,
                    tenantId,
                },
                select: { id: true },
            });
            return existing
                ? { updated: false, reason: "STALE" }
                : { updated: false, reason: "NOT_FOUND" };
        }
        // Recuperar la afiliación ya actualizada dentro de la misma transacción.
        const record = await this.findById(tenantId, affiliationId);
        if (!record) {
            throw new Error("La afiliación actualizada no se encontró dentro de la transacción.");
        }
        return { updated: true, record };
    }
}
exports.PrismaAffiliationRepository = PrismaAffiliationRepository;
