import cron from "node-cron";
import { NotificationProducerOutboxWorker } from "./infrastructure/prisma/notification-producer-outbox-worker";
import { NotificationDeliveryWorker } from "./infrastructure/prisma/notification-delivery-worker";
import { PrismaNotificationEmailRecipient } from "@/modules/identity/infrastructure/notifications/prisma-notification-email-recipient";
import { safeOperationalErrorCode } from "@/shared/observability/safe-operational-error-code";
import { backgroundWorkersEnabled } from "@/shared/observability/background-workers-enabled";

const producerOutbox = new NotificationProducerOutboxWorker();
const deliveryWorker = new NotificationDeliveryWorker(new PrismaNotificationEmailRecipient());
let running = false;
let missingSchemaReported = false;

if (backgroundWorkersEnabled()) cron.schedule("* * * * * *", async () => {
  if (running) return;
  running = true;
  try {
    const events = await producerOutbox.processBatch();
    if (events.dead > 0) console.error("[Notifications] revisar eventos en DLQ", { dead: events.dead });
    if (process.env.NOTIFICATIONS_EMAIL_ENABLED === "true") {
      const deliveries = await deliveryWorker.processBatch();
      if (deliveries.dead > 0) console.error("[Notifications] revisar entregas email en DLQ", { dead: deliveries.dead });
    }
    missingSchemaReported = false;
  } catch (error) {
    const missingTable = (error as { code?: string; meta?: { modelName?: string; code?: string } })?.code === "P2021"
      && String((error as { meta?: { modelName?: string } }).meta?.modelName ?? "").startsWith("Notification");
    if (missingTable) {
      if (!missingSchemaReported) console.error('[Notifications] worker pausado: aplica migraciones con "npx prisma migrate deploy" antes de procesar eventos.');
      missingSchemaReported = true;
    } else {
      console.error("[Notifications] worker batch failed", {
        code: safeOperationalErrorCode(error, "UNKNOWN_NOTIFICATION_WORKER_ERROR"),
      });
    }
  } finally {
    running = false;
  }
});
