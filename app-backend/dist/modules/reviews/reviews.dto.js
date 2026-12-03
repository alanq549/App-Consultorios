"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ModerateReviewDTO = exports.GetReviewsByAppointmentsDTO = exports.CreateReviewDTO = void 0;
const zod_1 = require("zod");
exports.CreateReviewDTO = zod_1.z.object({
    appointmentId: zod_1.z.number(),
    rating: zod_1.z.number().min(1).max(5),
    comment: zod_1.z.string().max(500).optional()
});
/// Lote de citas del que se solicitan reseñas. Las citas en las que el usuario no participa se
/// descartan en el servicio (lectura sólo por propiedad).
exports.GetReviewsByAppointmentsDTO = zod_1.z.object({
    appointmentIds: zod_1.z.array(zod_1.z.number().int()),
});
exports.ModerateReviewDTO = zod_1.z.object({
    action: zod_1.z.enum(["CORRECT", "TAKEDOWN", "RESTORE"]),
    reasonCode: zod_1.z.string().trim().min(1).max(80),
    reasonText: zod_1.z.string().trim().max(1000).optional(),
    rating: zod_1.z.number().int().min(1).max(5).optional(),
    comment: zod_1.z.string().max(500).nullable().optional(),
}).strict().superRefine((value, ctx) => {
    if (value.action === "CORRECT" && value.rating === undefined && value.comment === undefined) {
        ctx.addIssue({ code: "custom", message: "La corrección requiere rating o comentario.", path: ["rating"] });
    }
    if (value.action !== "CORRECT" && (value.rating !== undefined || value.comment !== undefined)) {
        ctx.addIssue({ code: "custom", message: "Solo la acción CORRECT admite contenido.", path: ["action"] });
    }
});
