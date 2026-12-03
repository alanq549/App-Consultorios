"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ReviewsOutboxController = void 0;
const zod_1 = require("zod");
const prisma_review_outbox_operations_1 = require("./infrastructure/prisma/prisma-review-outbox-operations");
const operations = new prisma_review_outbox_operations_1.PrismaReviewOutboxOperations();
class ReviewsOutboxController {
    static async listDead(_req, res, next) {
        try {
            return res.json(await operations.listDeadEvents());
        }
        catch (error) {
            next(error);
        }
    }
    static async redrive(req, res, next) {
        try {
            const eventId = zod_1.z.string().uuid().parse(req.params.eventId);
            const input = zod_1.z.object({
                reasonCode: zod_1.z.string().trim().min(1).max(80),
                reasonText: zod_1.z.string().trim().max(500).optional(),
            }).parse(req.body);
            await operations.redriveDeadEvent({ eventId, actorUserId: req.user.id, ...input });
            return res.status(202).json({ eventId, status: "PENDING" });
        }
        catch (error) {
            next(error);
        }
    }
}
exports.ReviewsOutboxController = ReviewsOutboxController;
