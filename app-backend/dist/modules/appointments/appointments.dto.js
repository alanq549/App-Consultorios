"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.UpdateAppointmentStatusSchema = exports.CreateGuestAppointmentSchema = exports.AppointmentReadPageQuerySchema = exports.ReadAppointmentPaymentAuditQuerySchema = exports.UpdateAppointmentPaymentSchema = exports.CreateAppointmentSchema = void 0;
// src/modules/appointments/appointments.dto.ts
const zod_1 = require("zod");
const SLOT_MINUTES = 15;
exports.CreateAppointmentSchema = zod_1.z.object({
    professionalProfileId: zod_1.z.number().int(),
    serviceId: zod_1.z.number().int(),
    date: zod_1.z.string().regex(/^\d{4}-\d{2}-\d{2}$/), // YYYY-MM-DD
    startMin: zod_1.z
        .number()
        .int()
        .min(0)
        .max(1440)
        .refine((v) => v % SLOT_MINUTES === 0, {
        message: "startMin debe ser múltiplo de 15",
    }),
    notes: zod_1.z.string().optional(),
});
exports.UpdateAppointmentPaymentSchema = zod_1.z.object({
    status: zod_1.z.enum(["CONFIRMED", "FAILED"]),
    reasonCode: zod_1.z.enum(["MANUAL_PAYMENT_RECEIVED", "PAYMENT_ATTEMPT_FAILED", "LATE_PAYMENT_RECEIVED"]),
    commandId: zod_1.z.string().uuid(),
});
exports.ReadAppointmentPaymentAuditQuerySchema = zod_1.z.object({
    limit: zod_1.z.coerce.number().int().min(1).max(100).default(25),
    cursor: zod_1.z.coerce.number().int().positive().optional(),
});
exports.AppointmentReadPageQuerySchema = zod_1.z.object({
    limit: zod_1.z.coerce.number().int().min(1).max(100).default(25),
    cursor: zod_1.z.string().min(1).max(512).optional(),
});
/// clientes ocacionales (invitados) los registran los profesionales.
/// `date` usa el mismo formato calendario (`YYYY-MM-DD`) que `CreateAppointmentSchema`: el servicio
/// lo combina con `"T00:00:00Z"` para obtener el instante de la cita.
exports.CreateGuestAppointmentSchema = zod_1.z.object({
    professionalProfileId: zod_1.z.number().int(),
    serviceId: zod_1.z.number().int(),
    date: zod_1.z.string().regex(/^\d{4}-\d{2}-\d{2}$/), // YYYY-MM-DD
    startMin: zod_1.z.number().int().min(0).max(1440),
    notes: zod_1.z.string().optional(),
    guestName: zod_1.z.string(),
    guestEmail: zod_1.z.string().email().optional(),
    guestPhone: zod_1.z.string().optional(),
});
// DTO para actualizar el estado de una cita (confirmar o cancelar)
exports.UpdateAppointmentStatusSchema = zod_1.z.object({
    status: zod_1.z.enum(["CONFIRMED", "CANCELLED"]),
});
