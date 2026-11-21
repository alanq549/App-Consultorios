"use strict";
/// ARCHIVO: src/modules/scheduling/application/dto/schedule.dto.ts
/// DTOs de entrada del CRUD de horarios (contexto Scheduling, Fase 6).
///
/// D0-2: convención ISO `1=lunes … 7=domingo`. Se admite además el `0` histórico que significaba
/// domingo y se normaliza a `7`; `1–6` se conservan tal cual. Los límites del bloque deben ser
/// múltiplos de 15 minutos (D0-7) y cumplir `0 ≤ startMin < endMin ≤ 1440`.
Object.defineProperty(exports, "__esModule", { value: true });
exports.UpdateScheduleSchema = exports.CreateScheduleSchema = void 0;
const zod_1 = require("zod");
const schedule_block_1 = require("../../domain/schedule-block");
/// Día ISO `1–7`; el `0` heredado se normaliza a domingo (`7`).
const isoDayOfWeek = zod_1.z
    .number()
    .int()
    .min(0)
    .max(7)
    .transform((value) => (value === 0 ? 7 : value));
exports.CreateScheduleSchema = zod_1.z
    .object({
    dayOfWeek: isoDayOfWeek,
    /// `endMin` puede ser 1440 (fin del día); `startMin` queda por debajo de 1440.
    startMin: zod_1.z.number().int().min(0).max(1439),
    endMin: zod_1.z.number().int().min(0).max(schedule_block_1.MINUTES_PER_DAY),
})
    .refine((data) => data.startMin % schedule_block_1.SLOT_MINUTES === 0, {
    message: "startMin debe ser múltiplo de 15",
})
    .refine((data) => data.endMin % schedule_block_1.SLOT_MINUTES === 0, {
    message: "endMin debe ser múltiplo de 15",
})
    .refine((data) => data.endMin > data.startMin, {
    message: "endMin debe ser mayor que startMin",
});
exports.UpdateScheduleSchema = zod_1.z.object({
    startMin: zod_1.z.number().int().min(0).max(1439).optional(),
    endMin: zod_1.z.number().int().min(0).max(schedule_block_1.MINUTES_PER_DAY).optional(),
    isActive: zod_1.z.boolean().optional(),
});
