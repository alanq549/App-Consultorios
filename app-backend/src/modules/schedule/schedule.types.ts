// src/modules/schedule/schedule.types.ts
export interface ScheduleEntity {
  id: number;
  profileId: number;
  dayOfWeek: number; // ISO 1 = Lunes … 7 = Domingo (D0-2)
  startMin: number;
  endMin: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}
