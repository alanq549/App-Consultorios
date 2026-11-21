"use strict";
/// ARCHIVO: src/modules/catalog/application/use-cases/request-professional-specialty.use-case.ts
/// Caso de uso: el profesional solicita una especialidad para su perfil (Catalog).
Object.defineProperty(exports, "__esModule", { value: true });
exports.RequestProfessionalSpecialtyUseCase = void 0;
const catalog_errors_1 = require("../../domain/catalog-errors");
const professional_specialty_entity_1 = require("../../domain/professional-specialty.entity");
class RequestProfessionalSpecialtyUseCase {
    constructor(specialtyRepo, professionalSpecialtyRepo, professionalProfilePort, notificationPort, transactionRunner) {
        this.specialtyRepo = specialtyRepo;
        this.professionalSpecialtyRepo = professionalSpecialtyRepo;
        this.professionalProfilePort = professionalProfilePort;
        this.notificationPort = notificationPort;
        this.transactionRunner = transactionRunner;
    }
    async execute(input) {
        const { professionalId, specialtyId } = input;
        // Ejecutar validaciones y persistencia dentro de una transacción serializada
        const created = await this.transactionRunner.run(async (tx) => {
            // 1. Bloqueo pesimista sobre el perfil del profesional para serializar solicitudes concurrentes
            // y prevenir sobrepasar la cuota máxima permitida (P1).
            await this.professionalProfilePort.lockProfileForUpdate(professionalId, tx);
            // 2. Verificar existencia y estado activo de la especialidad
            const specialty = await this.specialtyRepo.findById(specialtyId, tx);
            if (!specialty || !specialty.isActive) {
                throw new catalog_errors_1.SpecialtyInactiveError("La especialidad no existe o está desactivada");
            }
            // 3. Verificar si ya existe relación previa
            const existing = await this.professionalSpecialtyRepo.findByProfessionalAndSpecialty(professionalId, specialtyId, tx);
            if (existing) {
                throw new catalog_errors_1.ProfessionalSpecialtyAlreadyExistsError("El profesional ya solicitó esta especialidad");
            }
            // 4. Limitar pendientes (máximo 2 simultáneas) bajo el lock adquirido
            const pendingCount = await this.professionalSpecialtyRepo.countPendingByProfessional(professionalId, tx);
            if (pendingCount >= 2) {
                throw new catalog_errors_1.MaxPendingSpecialtiesExceededError("No puedes solicitar más de 2 especialidades pendientes");
            }
            // 5. Crear entidad y persistir
            const request = professional_specialty_entity_1.ProfessionalSpecialty.createRequest(professionalId, specialtyId);
            return this.professionalSpecialtyRepo.save(request, tx);
        });
        // 6. Notificación post-commit best-effort (la notificación no determina el commit)
        try {
            await this.notificationPort.notifySpecialtyRequested(professionalId);
        }
        catch (err) {
            console.error("Fallo observable en notificación post-commit de solicitud de especialidad:", {
                professionalId,
                specialtyId,
                error: err,
            });
        }
        return {
            professionalId: created.professionalId,
            specialtyId: created.specialtyId,
            status: created.status,
            requestedAt: created.requestedAt,
            reviewedAt: created.reviewedAt,
        };
    }
}
exports.RequestProfessionalSpecialtyUseCase = RequestProfessionalSpecialtyUseCase;
