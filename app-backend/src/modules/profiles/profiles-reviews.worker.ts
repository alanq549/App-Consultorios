import cron from "node-cron";
import { ProfileReviewRatingOutboxConsumer } from "./infrastructure/reviews/review-rating-outbox-consumer";

const ratingWorker = new ProfileReviewRatingOutboxConsumer();
let running = false;

cron.schedule("* * * * * *", async () => {
  if (running) return;
  running = true;
  try {
    const result = await ratingWorker.processBatch();
    if (result.failed > 0 || result.deadLettered > 0) console.error("[Reviews] rating projection failures", result);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[Reviews] rating projection batch failed", { message: message.slice(0, 160) });
  } finally {
    running = false;
  }
});
