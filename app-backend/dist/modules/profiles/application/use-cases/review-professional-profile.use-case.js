"use strict";
/// ARCHIVO: src/modules/profiles/application/use-cases/review-professional-profile.use-case.ts
/// Caso de uso: Revisión de perfil profesional por ADMIN (Misión 4 - Fase 4).
Object.defineProperty(exports, "__esModule", { value: true });
exports.ReviewProfessionalProfileUseCase = void 0;
class ReviewProfessionalProfileUseCase {
    constructor(professionalProfileRepo, specialtyChecker, notificationPort) {
        this.professionalProfileRepo = professionalProfileRepo;
        this.specialtyChecker = specialtyChecker;
        this.notificationPort = notificationPort;
    }
    async execute(command) {
        const { profileId, status } = command;
        // Transición atómica con lock de fila en BD (serializa revisiones concurrentes y prerrequisitos de specialty)
        const updated = await this.professionalProfileRepo.executeTransition(profileId, status, this.specialtyChecker);
        // Notificación post-commit best-effort (solo si el estado cambió efectivamente)
        if (this.notificationPort &&
            updated.previousStatus !== updated.verificationStatus) {
            try {
                if (status === "APPROVED") {
                    await this.notificationPort.notifyProfileApproved(updated.userId);
                }
                else if (status === "REJECTED") {
                    await this.notificationPort.notifyProfileRejected(updated.userId);
                }
            }
            catch (err) {
                console.error("Fallo observable en notificación post-commit:", {
                    profileId,
                    userId: updated.userId,
                    status,
                    error: err,
                });
            }
        }
        return updated;
    }
}
exports.ReviewProfessionalProfileUseCase = ReviewProfessionalProfileUseCase;
