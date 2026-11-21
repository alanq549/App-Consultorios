import type { AppointmentLifecycleStatus } from "../../domain/appointment-lifecycle-policy";

export interface AppointmentReviewTarget {
  appointmentId: number;
  status: AppointmentLifecycleStatus;
  professionalProfileId: number;
  professionalUserId: number;
  hasReview: boolean;
}

export interface ProfessionalReviewPresentationItem {
  id: number;
  appointmentId: number;
  rating: number;
  comment: string | null;
  createdAt: Date;
  updatedAt: Date;
  appointment: {
    clientProfile: {
      name: string;
      lastName: string | null;
      avatar: string | null;
    } | null;
  };
}

/** Read contract for Reviews; hides Appointment persistence and enforces participant scope. */
export interface AppointmentReviewEligibilityPort {
  findClientReviewTarget(
    appointmentId: number,
    clientUserId: number,
  ): Promise<AppointmentReviewTarget | null>;
  isParticipant(appointmentId: number, userId: number): Promise<boolean>;
  findParticipantAppointmentIds(appointmentIds: number[], userId: number): Promise<number[]>;
  findProfessionalReviews(
    professionalProfileId: number,
  ): Promise<ProfessionalReviewPresentationItem[]>;
}
