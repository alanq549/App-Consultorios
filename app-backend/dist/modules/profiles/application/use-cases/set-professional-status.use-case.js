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
        const updated = await this.professionalProfileRepo.executeTransition(profileId, status, this.specialtyChecker);
        // Notificación post-commit best-effort (solo si hubo cambio de estado)
        if (this.notificationPort &&
            updated.previousStatus !== updated.verificationStatus) {
            try {
                if (status === "APPROVED") {
                    await this.notificationPort.notifyProfileApproved(updated.userId);
                }
                else if (status === "SUSPENDED") {
                    await this.notificationPort.notifyProfileSuspended(updated.userId);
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
exports.SetProfessionalStatusUseCase = SetProfessionalStatusUseCase;
