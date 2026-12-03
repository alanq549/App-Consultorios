"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const node_cron_1 = __importDefault(require("node-cron"));
const review_rating_outbox_consumer_1 = require("./infrastructure/reviews/review-rating-outbox-consumer");
const ratingWorker = new review_rating_outbox_consumer_1.ProfileReviewRatingOutboxConsumer();
let running = false;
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
        const message = error instanceof Error ? error.message : String(error);
        console.error("[Reviews] rating projection batch failed", { message: message.slice(0, 160) });
    }
    finally {
        running = false;
    }
});
