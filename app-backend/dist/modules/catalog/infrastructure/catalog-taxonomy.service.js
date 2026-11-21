"use strict";
/// ARCHIVO: src/modules/catalog/infrastructure/catalog-taxonomy.service.ts
/// Implementación de CatalogTaxonomyContract para consumo inter-módulos.
/// Su instanciación y conexión con consumidores se gestiona desde el wiring de aplicación (src/app.wiring.ts).
Object.defineProperty(exports, "__esModule", { value: true });
exports.CatalogTaxonomyService = void 0;
const prisma_specialty_repository_1 = require("./prisma/prisma-specialty-repository");
const catalog_errors_1 = require("../domain/catalog-errors");
class CatalogTaxonomyService {
    constructor(specialtyRepo = new prisma_specialty_repository_1.PrismaSpecialtyRepository()) {
        this.specialtyRepo = specialtyRepo;
    }
    async findActiveById(id, txContext) {
        const specialty = await this.specialtyRepo.findById(id, txContext);
        if (!specialty || !specialty.isActive) {
            return null;
        }
        return {
            id: specialty.id,
            name: specialty.name,
            description: specialty.description,
            isActive: specialty.isActive,
        };
    }
    async ensureActiveSpecialtyExists(id, txContext) {
        const specialty = await this.specialtyRepo.findById(id, txContext);
        if (!specialty) {
            throw new catalog_errors_1.SpecialtyNotFoundError("Especialidad no encontrada");
        }
        if (!specialty.isActive) {
            throw new catalog_errors_1.SpecialtyInactiveError("La especialidad no existe o está desactivada");
        }
        return {
            id: specialty.id,
            name: specialty.name,
            description: specialty.description,
            isActive: specialty.isActive,
        };
    }
}
exports.CatalogTaxonomyService = CatalogTaxonomyService;
