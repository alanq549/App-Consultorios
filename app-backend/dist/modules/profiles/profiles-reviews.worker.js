"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const node_cron_1 = __importDefault(require("node-cron"));
const review_rating_outbox_consumer_1 = require("./infrastructure/reviews/review-rating-outbox-consumer");
const safe_operational_error_code_1 = require("@/shared/observability/safe-operational-error-code");
const background_workers_enabled_1 = require("@/shared/observability/background-workers-enabled");
const ratingWorker = new review_rating_outbox_consumer_1.ProfileReviewRatingOutboxConsumer();
let running = false;
if ((0, background_workers_enabled_1.backgroundWorkersEnabled)())
    node_cron_1.default.schedule("* * * * * *", async () => {
        if (running)
            return;
        running = true;
        try {
            const result = await ratingWorker.processBatch();
            if (result.failed > 0 || result.deadLettered > 0)
                console.error("[Reviews] rating projection failures", result);
        }
        catch (error) {
            console.error("[Reviews] rating projection batch failed", {
                code: (0, safe_operational_error_code_1.safeOperationalErrorCode)(error, "UNKNOWN_REVIEW_PROJECTION_ERROR"),
            });
        }
        finally {
            running = false;
        }
    });
