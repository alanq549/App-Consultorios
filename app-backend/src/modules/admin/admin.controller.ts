// src/modules/admin/admin.controller.ts
import { Request, Response } from "express";
import type { NotificationEventPublisherPort } from "@/modules/notifications/application/ports/notification-event-publisher.port";
import { PrismaProfessionalProfileRepository } from "@/modules/profiles/infrastructure/prisma/prisma-professional-profile-repository";
import { PrismaCatalogSpecialtyChecker } from "@/modules/profiles/infrastructure/prisma/prisma-catalog-specialty-checker";
import { ReviewProfessionalProfileUseCase } from "@/modules/profiles/application/use-cases/review-professional-profile.use-case";
import { SetProfessionalStatusUseCase } from "@/modules/profiles/application/use-cases/set-professional-status.use-case";
import { GetPendingProfilesUseCase } from "@/modules/profiles/application/use-cases/get-pending-profiles.use-case";
import { GetAllProfilesUseCase } from "@/modules/profiles/application/use-cases/get-all-profiles.use-case";
import {
  ProfileNotFoundError,
  InvalidProfileStatusTransitionError,
  ProfileMissingSpecialtyError,
} from "@/modules/profiles/domain/profile-errors";
import { safeOperationalErrorCode } from "@/shared/observability/safe-operational-error-code";

const professionalProfileRepo = new PrismaProfessionalProfileRepository();
const specialtyChecker = new PrismaCatalogSpecialtyChecker();
let notificationPublisher: NotificationEventPublisherPort | undefined;
const notificationAdapter = {
  notifyProfileApproved: (userId: number, tx: import("@/shared/types/transaction-context").TransactionContext) => notificationPublisher?.notifyProfileApproved(userId, tx) ?? Promise.reject(new Error("Notifications publisher not configured")),
  notifyProfileRejected: (userId: number, tx: import("@/shared/types/transaction-context").TransactionContext) => notificationPublisher?.notifyProfileRejected(userId, tx) ?? Promise.reject(new Error("Notifications publisher not configured")),
  notifyProfileSuspended: (userId: number, tx: import("@/shared/types/transaction-context").TransactionContext) => notificationPublisher?.notifyProfileSuspended(userId, tx) ?? Promise.reject(new Error("Notifications publisher not configured")),
};

const reviewProfessionalProfileUseCase = new ReviewProfessionalProfileUseCase(
  professionalProfileRepo,
  specialtyChecker,
  notificationAdapter
);

const setProfessionalStatusUseCase = new SetProfessionalStatusUseCase(
  professionalProfileRepo,
  specialtyChecker,
  notificationAdapter
);

const getPendingProfilesUseCase = new GetPendingProfilesUseCase(
  professionalProfileRepo
);

const getAllProfilesUseCase = new GetAllProfilesUseCase(
  professionalProfileRepo
);

export class AdminController {
  static injectNotificationPublisher(publisher: NotificationEventPublisherPort): void {
    notificationPublisher = publisher;
  }

  static async reviewProfessionalProfile(req: Request, res: Response) {
    try {
      const profileId = Number(req.params.profileId);
      const { status } = req.body;

      if (!["APPROVED", "REJECTED"].includes(status)) {
        return res.status(400).json({
          message: "Status inválido",
        });
      }

      const result = await reviewProfessionalProfileUseCase.execute({
        profileId,
        status,
      });

      return res.json({
        message: "Perfil revisado correctamente",
        profile: result,
      });
    } catch (error) {
      if (
        error instanceof InvalidProfileStatusTransitionError ||
        error instanceof ProfileMissingSpecialtyError
      ) {
        return res.status(400).json({
          message: error.message,
        });
      }
      if (error instanceof ProfileNotFoundError) {
        return res.status(404).json({
          message: error.message,
        });
      }
      return res.status(500).json({
        message: "Error al revisar perfil",
        error: safeOperationalErrorCode(error, "UNKNOWN_PROFILE_REVIEW_ERROR"),
      });
    }
  }

  static async getPendingProfiles(req: Request, res: Response) {
    try {
      const profiles = await getPendingProfilesUseCase.execute();
      return res.json(profiles);
    } catch (error) {
      return res.status(500).json({
        message: "Error al obtener perfiles pendientes",
        error: safeOperationalErrorCode(error, "UNKNOWN_PROFILE_READ_ERROR"),
      });
    }
  }

  static async getAllProfiles(req: Request, res: Response) {
    try {
      const profiles = await getAllProfilesUseCase.execute();
      return res.json(profiles);
    } catch (error) {
      return res.status(500).json({
        message: "Error al obtener perfiles",
        error: safeOperationalErrorCode(error, "UNKNOWN_PROFILE_READ_ERROR"),
      });
    }
  }

  static async setProfileStatus(req: Request, res: Response) {
    try {
      const profileId = Number(req.params.profileId);
      const { status } = req.body;

      if (!["APPROVED", "SUSPENDED"].includes(status)) {
        return res.status(400).json({
          message: "Status inválido",
        });
      }

      const result = await setProfessionalStatusUseCase.execute({
        profileId,
        status,
      });

      return res.json({
        message: "Estado del perfil actualizado correctamente",
        profile: result,
      });
    } catch (error) {
      if (
        error instanceof InvalidProfileStatusTransitionError ||
        error instanceof ProfileMissingSpecialtyError
      ) {
        return res.status(400).json({
          message: error.message,
        });
      }
      if (error instanceof ProfileNotFoundError) {
        return res.status(404).json({
          message: error.message,
        });
      }
      return res.status(500).json({
        message: "Error al actualizar estado del perfil",
        error: safeOperationalErrorCode(error, "UNKNOWN_PROFILE_STATUS_ERROR"),
      });
    }
  }
}
