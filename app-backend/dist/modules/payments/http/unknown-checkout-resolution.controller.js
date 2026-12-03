"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.UnknownCheckoutResolutionController = void 0;
const resolve_unknown_checkout_use_case_1 = require("../application/use-cases/resolve-unknown-checkout.use-case");
class UnknownCheckoutResolutionController {
    constructor(resolveUnknown) {
        this.resolveUnknown = resolveUnknown;
        this.handle = async (req, res, next) => {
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
                const result = await this.resolveUnknown.execute({ attemptId: req.params.attemptId, actorUserId: actorUserId, evidence });
                res.status(200).json({ success: true, ...result });
            }
            catch (error) {
                if (error instanceof resolve_unknown_checkout_use_case_1.UnknownCheckoutResolutionError) {
                    const status = error.code === "ATTEMPT_NOT_FOUND" ? 404 : error.code === "CONCURRENT_CHANGE" ? 409 : 409;
                    res.status(status).json({ success: false, code: error.code });
                    return;
                }
                next(error);
            }
        };
    }
}
exports.UnknownCheckoutResolutionController = UnknownCheckoutResolutionController;
