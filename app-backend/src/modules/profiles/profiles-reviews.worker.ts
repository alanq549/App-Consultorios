import cron from "node-cron";
import { ProfileReviewRatingOutboxConsumer } from "./infrastructure/reviews/review-rating-outbox-consumer";
import { safeOperationalErrorCode } from "@/shared/observability/safe-operational-error-code";
import { backgroundWorkersEnabled } from "@/shared/observability/background-workers-enabled";

const ratingWorker = new ProfileReviewRatingOutboxConsumer();
let running = false;

if (backgroundWorkersEnabled()) cron.schedule("* * * * * *", async () => {
  if (running) return;
  running = true;
  try {
    const result = await ratingWorker.processBatch();
    if (result.failed > 0 || result.deadLettered > 0) console.error("[Reviews] rating projection failures", result);
  } catch (error) {
    console.error("[Reviews] rating projection batch failed", {
      code: safeOperationalErrorCode(error, "UNKNOWN_REVIEW_PROJECTION_ERROR"),
    });
  } finally {
    running = false;
  }
});
