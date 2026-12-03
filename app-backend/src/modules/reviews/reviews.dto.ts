import { z } from "zod";

export const CreateReviewDTO = z.object({
  appointmentId: z.number(),
  rating: z.number().min(1).max(5),
  comment: z.string().max(500).optional()
});

/// Lote de citas del que se solicitan reseñas. Las citas en las que el usuario no participa se
/// descartan en el servicio (lectura sólo por propiedad).
export const GetReviewsByAppointmentsDTO = z.object({
  appointmentIds: z.array(z.number().int()),
});

export const ModerateReviewDTO = z.object({
  action: z.enum(["CORRECT", "TAKEDOWN", "RESTORE"]),
  reasonCode: z.string().trim().min(1).max(80),
  reasonText: z.string().trim().max(1000).optional(),
  rating: z.number().int().min(1).max(5).optional(),
  comment: z.string().max(500).nullable().optional(),
}).strict().superRefine((value, ctx) => {
  if (value.action === "CORRECT" && value.rating === undefined && value.comment === undefined) {
    ctx.addIssue({code: "custom", message: "La corrección requiere rating o comentario.", path: ["rating"]});
  }
  if (value.action !== "CORRECT" && (value.rating !== undefined || value.comment !== undefined)) {
    ctx.addIssue({code: "custom", message: "Solo la acción CORRECT admite contenido.", path: ["action"]});
  }
});

export type CreateReviewInput = z.infer<typeof CreateReviewDTO>;
