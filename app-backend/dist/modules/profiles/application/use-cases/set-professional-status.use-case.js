"use strict";
/// ARCHIVO: src/modules/profiles/application/use-cases/set-professional-status.use-case.ts
/// Caso de uso: Cambiar estado (APPROVED | SUSPENDED) por ADMIN (Misión 4 - Fase 4).
Object.defineProperty(exports, "__esModule", { value: true });
exports.SetProfessionalStatusUseCase = void 0;
class SetProfessionalStatusUseCase {
    constructor(professionalProfileRepo, specialtyChecker, notificationPort) {
        this.professionalProfileRepo = professionalProfileRepo;
        this.specialtyChecker = specialtyChecker;
        this.notificationPort = notificationPort;
    }
    async execute(command) {
        const { profileId, status } = command;
        // Transición atómica con lock de fila en BD (serializa modificaciones concurrentes)
        const updated = await this.professionalProfileRepo.executeTransition(profileId, status, this.specialtyChecker, undefined, async (transition, tx) => {
            if (!this.notificationPort || transition.previousStatus === transition.verificationStatus)
                return;
            if (status === "APPROVED")
                await this.notificationPort.notifyProfileApproved(transition.userId, tx);
            else if (status === "SUSPENDED")
                await this.notificationPort.notifyProfileSuspended(transition.userId, tx);
        });
        return updated;
    }
}
exports.SetProfessionalStatusUseCase = SetProfessionalStatusUseCase;
