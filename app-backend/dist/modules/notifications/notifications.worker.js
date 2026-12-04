"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const node_cron_1 = __importDefault(require("node-cron"));
const notification_producer_outbox_worker_1 = require("./infrastructure/prisma/notification-producer-outbox-worker");
const notification_delivery_worker_1 = require("./infrastructure/prisma/notification-delivery-worker");
const prisma_notification_email_recipient_1 = require("@/modules/identity/infrastructure/notifications/prisma-notification-email-recipient");
const safe_operational_error_code_1 = require("@/shared/observability/safe-operational-error-code");
const background_workers_enabled_1 = require("@/shared/observability/background-workers-enabled");
const producerOutbox = new notification_producer_outbox_worker_1.NotificationProducerOutboxWorker();
const deliveryWorker = new notification_delivery_worker_1.NotificationDeliveryWorker(new prisma_notification_email_recipient_1.PrismaNotificationEmailRecipient());
let running = false;
let missingSchemaReported = false;
if ((0, background_workers_enabled_1.backgroundWorkersEnabled)())
    node_cron_1.default.schedule("* * * * * *", async () => {
        if (running)
            return;
        running = true;
        try {
            const events = await producerOutbox.processBatch();
            if (events.dead > 0)
                console.error("[Notifications] revisar eventos en DLQ", { dead: events.dead });
            if (process.env.NOTIFICATIONS_EMAIL_ENABLED === "true") {
                const deliveries = await deliveryWorker.processBatch();
                if (deliveries.dead > 0)
                    console.error("[Notifications] revisar entregas email en DLQ", { dead: deliveries.dead });
            }
            missingSchemaReported = false;
        }
        catch (error) {
            const missingTable = error?.code === "P2021"
                && String(error.meta?.modelName ?? "").startsWith("Notification");
            if (missingTable) {
                if (!missingSchemaReported)
                    console.error('[Notifications] worker pausado: aplica migraciones con "npx prisma migrate deploy" antes de procesar eventos.');
                missingSchemaReported = true;
            }
            else {
                console.error("[Notifications] worker batch failed", {
                    code: (0, safe_operational_error_code_1.safeOperationalErrorCode)(error, "UNKNOWN_NOTIFICATION_WORKER_ERROR"),
                });
            }
        }
        finally {
            running = false;
        }
    });
