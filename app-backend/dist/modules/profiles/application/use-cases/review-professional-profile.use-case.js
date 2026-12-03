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
        const updated = await this.professionalProfileRepo.executeTransition(profileId, status, this.specialtyChecker, undefined, async (transition, tx) => {
            if (!this.notificationPort || transition.previousStatus === transition.verificationStatus)
                return;
            if (status === "APPROVED")
                await this.notificationPort.notifyProfileApproved(transition.userId, tx);
            else if (status === "REJECTED")
                await this.notificationPort.notifyProfileRejected(transition.userId, tx);
        });
        return updated;
    }
}
exports.ReviewProfessionalProfileUseCase = ReviewProfessionalProfileUseCase;
