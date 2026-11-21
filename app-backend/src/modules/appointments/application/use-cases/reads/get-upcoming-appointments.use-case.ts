import type { AppointmentReadRepositoryPort } from "../../ports/appointment-read-repository.port";

export class GetUpcomingAppointmentsUseCase {
  constructor(private readonly repository: AppointmentReadRepositoryPort) {}

  execute(userId: number) {
    return this.repository.list(userId, "UPCOMING");
  }

  executePage(input: { userId: number; limit: number; cursor?: string }) {
    return this.repository.page({ ...input, direction: "UPCOMING" });
  }
}
