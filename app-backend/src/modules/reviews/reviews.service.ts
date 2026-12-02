import prisma from "@/shared/database/prisma";
import { CreateReviewInput } from "./reviews.dto";
import { Prisma } from "@prisma/client";
import type { NotificationEventPublisherPort } from "@/modules/notifications/application/ports/notification-event-publisher.port";
import { AppError } from "@/shared/errors/AppError";
import { PrismaActiveAffiliationChecker } from "@/modules/profiles/affiliations/infrastructure/prisma/prisma-active-affiliation-checker";
import type { AppointmentReviewEligibilityPort } from "@/modules/appointments/application/ports/appointment-review-eligibility.port";
import { createPrismaTransactionContext } from "@/shared/database/prisma-transaction-context";

/// Alcance multi-tenant de las reseñas: `Review` no guarda `tenantId`, así que la pertenencia del
/// profesional al tenant solicitado se deriva de su afiliación activa. Las superficies por
/// propiedad (crear, leer por cita y leer por lote) se acotan a la participación del usuario
/// autenticado en la cita y no asumen ningún tenant por defecto.
const activeAffiliationChecker = new PrismaActiveAffiliationChecker();


export class ReviewsService {
  private static appointmentEligibility?: AppointmentReviewEligibilityPort;
  private static notificationPublisher?: NotificationEventPublisherPort;

  static injectAppointmentEligibility(port: AppointmentReviewEligibilityPort): void {
    this.appointmentEligibility = port;
  }

  static injectNotificationPublisher(port: NotificationEventPublisherPort): void {
    this.notificationPublisher = port;
  }

  private static getAppointmentEligibility(): AppointmentReviewEligibilityPort {
    if (!this.appointmentEligibility) {
      throw new Error("La elegibilidad de cita para Reviews no está configurada en el composition root.");
    }
    return this.appointmentEligibility;
  }

  static async create(userId: number, data: CreateReviewInput) {
  const appointment = await this.getAppointmentEligibility().findClientReviewTarget(
    data.appointmentId,
    userId,
  );

  if (!appointment) throw new AppError("Cita no encontrada", 404);

  if (appointment.status !== "COMPLETED")
    throw new AppError("La cita no está completada", 400);

  if (appointment.hasReview) throw new AppError("La reseña ya existe", 409);

  const review = await prisma.$transaction(async (tx) => {
    const review = await tx.review.create({
      data: {
        appointmentId: data.appointmentId,
        rating: data.rating,
        comment: data.comment,
      },
    });

    await this.updateProfessionalRating(
      tx,
      appointment.professionalProfileId,
      data.rating,
    );

    if (!this.notificationPublisher) throw new Error("El publisher de Notifications no está configurado.");
    await this.notificationPublisher.notifyReview(
      appointment.professionalUserId,
      appointment.appointmentId,
      createPrismaTransactionContext(tx),
    );

    return review;
  });

  return review;
}

     /// Lectura pública del listado de reseñas de un profesional. Devuelve `null` cuando el
     /// profesional no tiene afiliación activa en el tenant solicitado, de modo que el controlador
     /// responda el mismo 404 uniforme que el resto del catálogo público.
     static async getProfessionalReviews(professionalProfileId: number, tenantId: number) {
        const isAffiliated = await activeAffiliationChecker.hasActiveAffiliation(
          professionalProfileId,
          tenantId,
        );

        if (!isAffiliated) {
          return null;
        }

        return this.getAppointmentEligibility().findProfessionalReviews(professionalProfileId);
    }

    /// Lectura por propiedad: sólo el cliente dueño de la cita o su profesional pueden leer la
    /// reseña. Cualquier otro usuario obtiene `null` (404 uniforme en el controlador).
    static async getByAppointment(appointmentId: number, userId: number) {
        const isParticipant = await this.getAppointmentEligibility().isParticipant(appointmentId, userId);

        if (!isParticipant) {
          return null;
        }

        return prisma.review.findUnique({
        where: { appointmentId },
        });
    }

    /// Lectura por propiedad en lote: se descartan los IDs de citas en las que el usuario no
    /// participa, de modo que nunca se filtran reseñas ajenas aunque el cliente los solicite.
    static async getByAppointments(appointmentIds: number[], userId: number) {
  const participantAppointmentIds = await this.getAppointmentEligibility().findParticipantAppointmentIds(
    appointmentIds,
    userId,
  );
  return prisma.review.findMany({
    where: {
      appointmentId: { in: participantAppointmentIds },
    },
  });
}

  static async updateProfessionalRating(
    tx: Prisma.TransactionClient,
    professionalProfileId: number,
    newRating: number,
  ) {
    const professional = await tx.professionalProfile.findUnique({
      where: { id: professionalProfileId },
      select: {
        ratingAvg: true,
        ratingCount: true,
      },
    });

    const currentAvg = professional?.ratingAvg ?? 0;
    const currentCount = professional?.ratingCount ?? 0;

    const newCount = currentCount + 1;

    const newAvg =
      (currentAvg * currentCount + newRating) / newCount;

    await tx.professionalProfile.update({
      where: { id: professionalProfileId },
      data: {
        ratingAvg: newAvg,
        ratingCount: newCount,
      },
    });
  }
}
