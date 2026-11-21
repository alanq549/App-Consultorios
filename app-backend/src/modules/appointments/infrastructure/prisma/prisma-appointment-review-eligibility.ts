import prisma from "@/shared/database/prisma";
import type { AppointmentLifecycleStatus } from "../../domain/appointment-lifecycle-policy";
import type {
  AppointmentReviewEligibilityPort,
  AppointmentReviewTarget,
  ProfessionalReviewPresentationItem,
} from "../../application/ports/appointment-review-eligibility.port";

/** Prisma implementation of the read contract exposed to Reviews. */
export class PrismaAppointmentReviewEligibility implements AppointmentReviewEligibilityPort {
  async findClientReviewTarget(
    appointmentId: number,
    clientUserId: number,
  ): Promise<AppointmentReviewTarget | null> {
    const appointment = await prisma.appointment.findFirst({
      where: {
        id: appointmentId,
        clientProfile: { userId: clientUserId },
      },
      select: {
        id: true,
        status: true,
        professionalProfileId: true,
        professional: { select: { userId: true } },
        review: { select: { appointmentId: true } },
      },
    });
    if (!appointment) return null;

    return {
      appointmentId: appointment.id,
      status: appointment.status as AppointmentLifecycleStatus,
      professionalProfileId: appointment.professionalProfileId,
      professionalUserId: appointment.professional.userId,
      hasReview: appointment.review !== null,
    };
  }

  async isParticipant(appointmentId: number, userId: number): Promise<boolean> {
    const appointment = await prisma.appointment.findFirst({
      where: {
        id: appointmentId,
        OR: [{ clientProfile: { userId } }, { professional: { userId } }],
      },
      select: { id: true },
    });
    return appointment !== null;
  }

  async findParticipantAppointmentIds(appointmentIds: number[], userId: number): Promise<number[]> {
    if (appointmentIds.length === 0) return [];
    const appointments = await prisma.appointment.findMany({
      where: {
        id: { in: appointmentIds },
        OR: [{ clientProfile: { userId } }, { professional: { userId } }],
      },
      select: { id: true },
    });
    return appointments.map(({ id }) => id);
  }

  async findProfessionalReviews(
    professionalProfileId: number,
  ): Promise<ProfessionalReviewPresentationItem[]> {
    return prisma.review.findMany({
      where: {
        appointment: {
          professionalProfileId,
        },
      },
      select: {
        id: true,
        appointmentId: true,
        rating: true,
        comment: true,
        createdAt: true,
        updatedAt: true,
        appointment: {
          select: {
            clientProfile: {
              select: { name: true, lastName: true, avatar: true },
            },
          },
        },
      },
      orderBy: {
        createdAt: "desc",
      },
    });
  }
}
