import { NextFunction, Request, Response } from "express";
import { z } from "zod";
import { PrismaReviewOutboxOperations } from "./infrastructure/prisma/prisma-review-outbox-operations";

const operations = new PrismaReviewOutboxOperations();

export class ReviewsOutboxController {
  static async listDead(_req: Request, res: Response, next: NextFunction) {
    try {
      return res.json(await operations.listDeadEvents());
    } catch (error) {
      next(error);
    }
  }

  static async redrive(req: Request, res: Response, next: NextFunction) {
    try {
      const eventId = z.string().uuid().parse(req.params.eventId);
      const input = z.object({
        reasonCode: z.string().trim().min(1).max(80),
        reasonText: z.string().trim().max(500).optional(),
      }).parse(req.body);
      await operations.redriveDeadEvent({ eventId, actorUserId: req.user!.id, ...input });
      return res.status(202).json({ eventId, status: "PENDING" });
    } catch (error) {
      next(error);
    }
  }
}
