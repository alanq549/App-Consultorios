"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ReviewsService = void 0;
const AppError_1 = require("../../src/shared/errors/AppError");
const prisma_active_affiliation_checker_1 = require("../../src/modules/profiles/affiliations/infrastructure/prisma/prisma-active-affiliation-checker");
const prisma_transaction_context_1 = require("../../src/shared/database/prisma-transaction-context");
const prisma_reviews_repository_1 = require("./infrastructure/prisma/prisma-reviews-repository");
const affiliations = new prisma_active_affiliation_checker_1.PrismaActiveAffiliationChecker();
const repository = new prisma_reviews_repository_1.PrismaReviewsRepository();
class ReviewsService {
    static injectAppointmentEligibility(port) { this.appointmentEligibility = port; }
    static injectNotificationPublisher(port) { this.notificationPublisher = port; }
    static eligibility() {
        if (!this.appointmentEligibility)
            throw new Error("La elegibilidad de cita para Reviews no está configurada.");
        return this.appointmentEligibility;
    }
    static async create(userId, data) {
        const appointment = await this.eligibility().findClientReviewTarget(data.appointmentId, userId);
        if (!appointment)
            throw new AppError_1.AppError("Cita no encontrada", 404);
        if (appointment.status !== "COMPLETED")
            throw new AppError_1.AppError("La cita no está completada", 400);
        if (appointment.hasReview)
            throw new AppError_1.AppError("La reseña ya existe", 409);
        const publisher = this.notificationPublisher;
        if (!publisher)
            throw new Error("El publisher de Notifications no está configurado.");
        try {
            return await repository.createWithEvent({
                appointmentId: data.appointmentId, professionalProfileId: appointment.professionalProfileId,
                tenantIdSnapshot: appointment.tenantIdSnapshot, clientUserId: appointment.clientUserId,
                rating: data.rating, comment: data.comment,
                notify: tx => publisher.notifyReview(appointment.professionalUserId, appointment.appointmentId, (0, prisma_transaction_context_1.createPrismaTransactionContext)(tx)),
            });
        }
        catch (error) {
            if (error?.code === "P2002")
                throw new AppError_1.AppError("La reseña ya existe", 409);
            throw error;
        }
    }
    static async getProfessionalReviews(professionalProfileId, tenantId) {
        if (!(await affiliations.hasActiveAffiliation(professionalProfileId, tenantId)))
            return null;
        const reviews = await repository.listPublic(professionalProfileId, tenantId);
        return reviews.map(({ rating, comment, createdAt }) => ({ rating, comment, publishedAt: createdAt }));
    }
    static async getByAppointment(appointmentId, userId) {
        if (!(await this.eligibility().isParticipant(appointmentId, userId)))
            return null;
        return repository.byAppointment(appointmentId);
    }
    static async getByAppointments(appointmentIds, userId) {
        const ids = await this.eligibility().findParticipantAppointmentIds(appointmentIds, userId);
        return repository.byAppointments(ids);
    }
    static moderate(input) { return repository.moderate(input); }
}
exports.ReviewsService = ReviewsService;
