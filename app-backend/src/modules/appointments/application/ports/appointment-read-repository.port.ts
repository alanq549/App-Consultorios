import type { AppointmentResponseDTO } from "../../appointments.dto";

export type AppointmentReadDirection = "UPCOMING" | "HISTORY";

export interface AppointmentReadPage {
  items: AppointmentResponseDTO[];
  nextCursor: string | null;
}

export interface AppointmentReadRepositoryPort {
  list(userId: number, direction: AppointmentReadDirection): Promise<AppointmentResponseDTO[]>;
  page(input: {
    userId: number;
    direction: AppointmentReadDirection;
    limit: number;
    cursor?: string;
  }): Promise<AppointmentReadPage>;
}
