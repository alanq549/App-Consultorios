import type { AppointmentLifecycleStatus } from "../../domain/appointment-lifecycle-policy";

export interface AppointmentReviewTarget {
  appointmentId: number;
  status: AppointmentLifecycleStatus;
  professionalProfileId: number;
  professionalUserId: number;
  clientUserId: number;
  tenantIdSnapshot: number | null;
  hasReview: boolean;
}

/** Read contract for Reviews; hides Appointment persistence and enforces participant scope. */
export interface AppointmentReviewEligibilityPort {
  findClientReviewTarget(
    appointmentId: number,
    clientUserId: number,
  ): Promise<AppointmentReviewTarget | null>;
  isParticipant(appointmentId: number, userId: number): Promise<boolean>;
  findParticipantAppointmentIds(appointmentIds: number[], userId: number): Promise<number[]>;
}
