import { CreateReviewInput } from "./reviews.dto";
import { AppError } from "@/shared/errors/AppError";
import { PrismaActiveAffiliationChecker } from "@/modules/profiles/affiliations/infrastructure/prisma/prisma-active-affiliation-checker";
import type { AppointmentReviewEligibilityPort } from "@/modules/appointments/application/ports/appointment-review-eligibility.port";
import type { NotificationEventPublisherPort } from "@/modules/notifications/application/ports/notification-event-publisher.port";
import { createPrismaTransactionContext } from "@/shared/database/prisma-transaction-context";
import { PrismaReviewsRepository } from "./infrastructure/prisma/prisma-reviews-repository";

const affiliations = new PrismaActiveAffiliationChecker();
const repository = new PrismaReviewsRepository();

export class ReviewsService {
  private static appointmentEligibility?: AppointmentReviewEligibilityPort;
  private static notificationPublisher?: NotificationEventPublisherPort;
  static injectAppointmentEligibility(port: AppointmentReviewEligibilityPort): void { this.appointmentEligibility = port; }
  static injectNotificationPublisher(port: NotificationEventPublisherPort): void { this.notificationPublisher = port; }
  private static eligibility(): AppointmentReviewEligibilityPort {
    if (!this.appointmentEligibility) throw new Error("La elegibilidad de cita para Reviews no está configurada.");
    return this.appointmentEligibility;
  }

  static async create(userId: number, data: CreateReviewInput) {
    const appointment = await this.eligibility().findClientReviewTarget(data.appointmentId, userId);
    if (!appointment) throw new AppError("Cita no encontrada", 404);
    if (appointment.status !== "COMPLETED") throw new AppError("La cita no está completada", 400);
    if (appointment.hasReview) throw new AppError("La reseña ya existe", 409);
    const publisher = this.notificationPublisher;
    if (!publisher) throw new Error("El publisher de Notifications no está configurado.");
    try {
      return await repository.createWithEvent({
        appointmentId: data.appointmentId, professionalProfileId: appointment.professionalProfileId,
        tenantIdSnapshot: appointment.tenantIdSnapshot, clientUserId: appointment.clientUserId,
        rating: data.rating, comment: data.comment,
        notify: tx => publisher.notifyReview(appointment.professionalUserId, appointment.appointmentId, createPrismaTransactionContext(tx)),
      });
    } catch (error: any) {
      if (error?.code === "P2002") throw new AppError("La reseña ya existe", 409);
      throw error;
    }
  }

  static async getProfessionalReviews(professionalProfileId: number, tenantId: number) {
    if (!(await affiliations.hasActiveAffiliation(professionalProfileId, tenantId))) return null;
    const reviews = await repository.listPublic(professionalProfileId, tenantId);
    return reviews.map(({rating, comment, createdAt}) => ({rating, comment, publishedAt: createdAt}));
  }
  static async getByAppointment(appointmentId: number, userId: number) {
    if (!(await this.eligibility().isParticipant(appointmentId, userId))) return null;
    return repository.byAppointment(appointmentId);
  }
  static async getByAppointments(appointmentIds: number[], userId: number) {
    const ids = await this.eligibility().findParticipantAppointmentIds(appointmentIds, userId);
    return repository.byAppointments(ids);
  }
  static moderate(input: Parameters<PrismaReviewsRepository["moderate"]>[0]) { return repository.moderate(input); }
}
