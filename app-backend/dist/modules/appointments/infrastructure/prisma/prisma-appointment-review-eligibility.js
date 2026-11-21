"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaAppointmentReviewEligibility = void 0;
const prisma_1 = __importDefault(require("../../../../src/shared/database/prisma"));
/** Prisma implementation of the read contract exposed to Reviews. */
class PrismaAppointmentReviewEligibility {
    async findClientReviewTarget(appointmentId, clientUserId) {
        const appointment = await prisma_1.default.appointment.findFirst({
            where: {
                id: appointmentId,
                clientProfile: { userId: clientUserId },
            },
            select: {
                id: true,
                status: true,
                professionalProfileId: true,
                professional: { select: { userId: true } },
                review: { select: { appointmentId: true } },
            },
        });
        if (!appointment)
            return null;
        return {
            appointmentId: appointment.id,
            status: appointment.status,
            professionalProfileId: appointment.professionalProfileId,
            professionalUserId: appointment.professional.userId,
            hasReview: appointment.review !== null,
        };
    }
    async isParticipant(appointmentId, userId) {
        const appointment = await prisma_1.default.appointment.findFirst({
            where: {
                id: appointmentId,
                OR: [{ clientProfile: { userId } }, { professional: { userId } }],
            },
            select: { id: true },
        });
        return appointment !== null;
    }
    async findParticipantAppointmentIds(appointmentIds, userId) {
        if (appointmentIds.length === 0)
            return [];
        const appointments = await prisma_1.default.appointment.findMany({
            where: {
                id: { in: appointmentIds },
                OR: [{ clientProfile: { userId } }, { professional: { userId } }],
            },
            select: { id: true },
        });
        return appointments.map(({ id }) => id);
    }
    async findProfessionalReviews(professionalProfileId) {
        return prisma_1.default.review.findMany({
            where: {
                appointment: {
                    professionalProfileId,
                },
            },
            select: {
                id: true,
                appointmentId: true,
                rating: true,
                comment: true,
                createdAt: true,
                updatedAt: true,
                appointment: {
                    select: {
                        clientProfile: {
                            select: { name: true, lastName: true, avatar: true },
                        },
                    },
                },
            },
            orderBy: {
                createdAt: "desc",
            },
        });
    }
}
exports.PrismaAppointmentReviewEligibility = PrismaAppointmentReviewEligibility;
