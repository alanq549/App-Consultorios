"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ReviewsController = void 0;
const reviews_service_1 = require("./reviews.service");
const reviews_dto_1 = require("./reviews.dto");
class ReviewsController {
    static async moderate(req, res, next) {
        try {
            const reviewId = Number(req.params.reviewId);
            if (!Number.isInteger(reviewId) || reviewId < 1)
                return res.status(400).json({ message: "Invalid review id" });
            const { action, reasonCode, reasonText, rating, comment } = reviews_dto_1.ModerateReviewDTO.parse(req.body);
            const review = await reviews_service_1.ReviewsService.moderate({ reviewId, actorUserId: req.user.id, action, reasonCode, reasonText, rating, comment });
            return res.json(review);
        }
        catch (err) {
            next(err);
        }
    }
    // crear review
    static async create(req, res, next) {
        try {
            const userId = req.user.id;
            const data = reviews_dto_1.CreateReviewDTO.parse(req.body);
            const review = await reviews_service_1.ReviewsService.create(userId, data);
            res.status(201).json(review);
        }
        catch (err) {
            next(err);
        }
    }
    // reviews de un profesional
    static async getProfessionalReviews(req, res, next) {
        try {
            const professionalProfileId = Number(req.params.professionalProfileId);
            if (Number.isNaN(professionalProfileId)) {
                return res
                    .status(400)
                    .json({ message: "Invalid professional profile id" });
            }
            const tenantId = res.locals.tenantId;
            const reviews = await reviews_service_1.ReviewsService.getProfessionalReviews(professionalProfileId, tenantId);
            // El profesional no pertenece al tenant seleccionado: respuesta uniforme de no encontrado.
            if (reviews === null) {
                return res.status(404).json({
                    message: "Perfil profesional no encontrado",
                });
            }
            return res.json(reviews);
        }
        catch (err) {
            next(err);
        }
    }
    static async getByAppointments(req, res, next) {
        try {
            // Sólo se devuelven las reseñas de citas en las que el usuario autenticado participa.
            const { appointmentIds } = reviews_dto_1.GetReviewsByAppointmentsDTO.parse(req.body);
            const reviews = await reviews_service_1.ReviewsService.getByAppointments(appointmentIds, req.user.id);
            res.json(reviews);
        }
        catch (err) {
            next(err);
        }
    }
    // review de una cita
    static async getByAppointment(req, res, next) {
        try {
            const appointmentId = Number(req.params.appointmentId);
            if (Number.isNaN(appointmentId)) {
                return res.status(400).json({ message: "Invalid appointment id" });
            }
            const review = await reviews_service_1.ReviewsService.getByAppointment(appointmentId, req.user.id);
            // Sin participación en la cita: respuesta uniforme de no encontrado.
            if (review === null) {
                return res.status(404).json({ message: "Reseña no encontrada" });
            }
            return res.json(review);
        }
        catch (err) {
            next(err);
        }
    }
}
exports.ReviewsController = ReviewsController;
