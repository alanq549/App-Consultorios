import type { AppointmentReadRepositoryPort } from "../../ports/appointment-read-repository.port";

export class GetAppointmentHistoryUseCase {
  constructor(private readonly repository: AppointmentReadRepositoryPort) {}

  execute(userId: number) {
    return this.repository.list(userId, "HISTORY");
  }

  executePage(input: { userId: number; limit: number; cursor?: string }) {
    return this.repository.page({ ...input, direction: "HISTORY" });
  }
}
