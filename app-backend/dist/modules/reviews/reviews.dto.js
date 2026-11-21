"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.GetReviewsByAppointmentsDTO = exports.CreateReviewDTO = void 0;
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
