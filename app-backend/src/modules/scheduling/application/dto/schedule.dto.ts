/// ARCHIVO: src/modules/scheduling/application/dto/schedule.dto.ts
/// DTOs de entrada del CRUD de horarios (contexto Scheduling, Fase 6).
///
/// D0-2: convención ISO `1=lunes … 7=domingo`. Se admite además el `0` histórico que significaba
/// domingo y se normaliza a `7`; `1–6` se conservan tal cual. Los límites del bloque deben ser
/// múltiplos de 15 minutos (D0-7) y cumplir `0 ≤ startMin < endMin ≤ 1440`.

import { z } from "zod";
import { MINUTES_PER_DAY, SLOT_MINUTES } from "../../domain/schedule-block";

/// Día ISO `1–7`; el `0` heredado se normaliza a domingo (`7`).
const isoDayOfWeek = z
  .number()
  .int()
  .min(0)
  .max(7)
  .transform((value) => (value === 0 ? 7 : value));

export const CreateScheduleSchema = z
  .object({
    dayOfWeek: isoDayOfWeek,
    /// `endMin` puede ser 1440 (fin del día); `startMin` queda por debajo de 1440.
    startMin: z.number().int().min(0).max(1439),
    endMin: z.number().int().min(0).max(MINUTES_PER_DAY),
  })
  .refine((data) => data.startMin % SLOT_MINUTES === 0, {
    message: "startMin debe ser múltiplo de 15",
  })
  .refine((data) => data.endMin % SLOT_MINUTES === 0, {
    message: "endMin debe ser múltiplo de 15",
  })
  .refine((data) => data.endMin > data.startMin, {
    message: "endMin debe ser mayor que startMin",
  });

export type CreateScheduleDTO = z.infer<typeof CreateScheduleSchema>;

export const UpdateScheduleSchema = z.object({
  startMin: z.number().int().min(0).max(1439).optional(),
  endMin: z.number().int().min(0).max(MINUTES_PER_DAY).optional(),
  isActive: z.boolean().optional(),
});

export type UpdateScheduleDTO = z.infer<typeof UpdateScheduleSchema>;
