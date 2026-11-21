"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ReviewsService = void 0;
const prisma_1 = __importDefault(require("../../src/shared/database/prisma"));
const notifications_service_1 = require("../notifications/notifications.service");
const AppError_1 = require("../../src/shared/errors/AppError");
const prisma_active_affiliation_checker_1 = require("../../src/modules/profiles/affiliations/infrastructure/prisma/prisma-active-affiliation-checker");
/// Alcance multi-tenant de las reseñas: `Review` no guarda `tenantId`, así que la pertenencia del
/// profesional al tenant solicitado se deriva de su afiliación activa. Las superficies por
/// propiedad (crear, leer por cita y leer por lote) se acotan a la participación del usuario
/// autenticado en la cita y no asumen ningún tenant por defecto.
const activeAffiliationChecker = new prisma_active_affiliation_checker_1.PrismaActiveAffiliationChecker();
class ReviewsService {
    static injectAppointmentEligibility(port) {
        this.appointmentEligibility = port;
    }
    static getAppointmentEligibility() {
        if (!this.appointmentEligibility) {
            throw new Error("La elegibilidad de cita para Reviews no está configurada en el composition root.");
        }
        return this.appointmentEligibility;
    }
    static async create(userId, data) {
        const appointment = await this.getAppointmentEligibility().findClientReviewTarget(data.appointmentId, userId);
        if (!appointment)
            throw new AppError_1.AppError("Cita no encontrada", 404);
        if (appointment.status !== "COMPLETED")
            throw new AppError_1.AppError("La cita no está completada", 400);
        if (appointment.hasReview)
            throw new AppError_1.AppError("La reseña ya existe", 409);
        const review = await prisma_1.default.$transaction(async (tx) => {
            const review = await tx.review.create({
                data: {
                    appointmentId: data.appointmentId,
                    rating: data.rating,
                    comment: data.comment,
                },
            });
            await this.updateProfessionalRating(tx, appointment.professionalProfileId, data.rating);
            return review;
        });
        // La notificación es best-effort: la reseña y el rating ya quedaron confirmados en la
        // transacción y no deben revertirse (ni devolver error al cliente) si falla el aviso.
        try {
            await notifications_service_1.NotificationService.notifyReview(appointment.professionalUserId, appointment.appointmentId);
        }
        catch (error) {
            console.error("No se pudo notificar la nueva reseña al profesional", error);
        }
        return review;
    }
    /// Lectura pública del listado de reseñas de un profesional. Devuelve `null` cuando el
    /// profesional no tiene afiliación activa en el tenant solicitado, de modo que el controlador
    /// responda el mismo 404 uniforme que el resto del catálogo público.
    static async getProfessionalReviews(professionalProfileId, tenantId) {
        const isAffiliated = await activeAffiliationChecker.hasActiveAffiliation(professionalProfileId, tenantId);
        if (!isAffiliated) {
            return null;
        }
        return this.getAppointmentEligibility().findProfessionalReviews(professionalProfileId);
    }
    /// Lectura por propiedad: sólo el cliente dueño de la cita o su profesional pueden leer la
    /// reseña. Cualquier otro usuario obtiene `null` (404 uniforme en el controlador).
    static async getByAppointment(appointmentId, userId) {
        const isParticipant = await this.getAppointmentEligibility().isParticipant(appointmentId, userId);
        if (!isParticipant) {
            return null;
        }
        return prisma_1.default.review.findUnique({
            where: { appointmentId },
        });
    }
    /// Lectura por propiedad en lote: se descartan los IDs de citas en las que el usuario no
    /// participa, de modo que nunca se filtran reseñas ajenas aunque el cliente los solicite.
    static async getByAppointments(appointmentIds, userId) {
        const participantAppointmentIds = await this.getAppointmentEligibility().findParticipantAppointmentIds(appointmentIds, userId);
        return prisma_1.default.review.findMany({
            where: {
                appointmentId: { in: participantAppointmentIds },
            },
        });
    }
    static async updateProfessionalRating(tx, professionalProfileId, newRating) {
        const professional = await tx.professionalProfile.findUnique({
            where: { id: professionalProfileId },
            select: {
                ratingAvg: true,
                ratingCount: true,
            },
        });
        const currentAvg = professional?.ratingAvg ?? 0;
        const currentCount = professional?.ratingCount ?? 0;
        const newCount = currentCount + 1;
        const newAvg = (currentAvg * currentCount + newRating) / newCount;
        await tx.professionalProfile.update({
            where: { id: professionalProfileId },
            data: {
                ratingAvg: newAvg,
                ratingCount: newCount,
            },
        });
    }
}
exports.ReviewsService = ReviewsService;
