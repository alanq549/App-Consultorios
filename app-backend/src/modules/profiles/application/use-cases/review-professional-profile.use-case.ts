/// ARCHIVO: src/modules/profiles/application/use-cases/review-professional-profile.use-case.ts
/// Caso de uso: Revisión de perfil profesional por ADMIN (Misión 4 - Fase 4).

import { ProfessionalProfileRepository } from "../ports/professional-profile-repository.port";
import { CatalogSpecialtyChecker } from "../ports/catalog-specialty-checker.port";
import { ProfessionalStatusMachine } from "../../domain/professional-status-machine";
import { ProfessionalProfileNotFoundError } from "../../domain/profile-errors";
import type { TransactionContext } from "@/shared/types/transaction-context";

export interface ReviewProfileCommand {
  profileId: number;
  status: "APPROVED" | "REJECTED";
}

export interface ProfileNotificationPort {
  notifyProfileApproved(userId: number, tx: TransactionContext): Promise<unknown>;
  notifyProfileRejected(userId: number, tx: TransactionContext): Promise<unknown>;
  notifyProfileSuspended(userId: number, tx: TransactionContext): Promise<unknown>;
}

export class ReviewProfessionalProfileUseCase {
  constructor(
    private readonly professionalProfileRepo: ProfessionalProfileRepository,
    private readonly specialtyChecker: CatalogSpecialtyChecker,
    private readonly notificationPort?: ProfileNotificationPort
  ) {}

  async execute(command: ReviewProfileCommand) {
    const { profileId, status } = command;

    // Transición atómica con lock de fila en BD (serializa revisiones concurrentes y prerrequisitos de specialty)
    const updated = await this.professionalProfileRepo.executeTransition(
      profileId,
      status,
      this.specialtyChecker,
      undefined,
      async (transition, tx) => {
        if (!this.notificationPort || transition.previousStatus === transition.verificationStatus) return;
        if (status === "APPROVED") await this.notificationPort.notifyProfileApproved(transition.userId, tx);
        else if (status === "REJECTED") await this.notificationPort.notifyProfileRejected(transition.userId, tx);
      },
    );

    return updated;
  }
}
