import type { NextFunction, Request, Response } from "express";
import { UnknownCheckoutResolutionError, ResolveUnknownCheckoutUseCase } from "../application/use-cases/resolve-unknown-checkout.use-case";

export class UnknownCheckoutResolutionController {
  constructor(private readonly resolveUnknown: ResolveUnknownCheckoutUseCase) {}

  handle = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const evidence = req.body?.evidence;
    if (typeof evidence !== "string" || evidence.trim().length < 12 || evidence.trim().length > 1000) {
      res.status(400).json({ success: false, code: "INVALID_RESOLUTION_EVIDENCE" });
      return;
    }
    const actorUserId = req.user?.id;
    if (!Number.isSafeInteger(actorUserId)) {
      res.status(401).json({ success: false, code: "AUTH_REQUIRED" });
      return;
    }
    try {
      const result = await this.resolveUnknown.execute({ attemptId: req.params.attemptId, actorUserId: actorUserId!, evidence });
      res.status(200).json({ success: true, ...result });
    } catch (error) {
      if (error instanceof UnknownCheckoutResolutionError) {
        const status = error.code === "ATTEMPT_NOT_FOUND" ? 404 : error.code === "CONCURRENT_CHANGE" ? 409 : 409;
        res.status(status).json({ success: false, code: error.code });
        return;
      }
      next(error);
    }
  };
}
