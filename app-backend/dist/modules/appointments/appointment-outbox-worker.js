"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.processAppointmentOutboxBatch = processAppointmentOutboxBatch;
const prisma_1 = __importDefault(require("../../src/shared/database/prisma"));
const prisma_appointment_outbox_dispatcher_1 = require("./infrastructure/prisma/prisma-appointment-outbox-dispatcher");
const redis_appointment_event_publisher_1 = require("./infrastructure/redis/redis-appointment-event-publisher");
const prisma_outbox_notification_consumer_1 = require("@/modules/notifications/infrastructure/appointments/prisma-outbox-notification-consumer");
/** Processes an outbox batch. A Redis client is mandatory in production so publication cannot silently disappear. */
async function processAppointmentOutboxBatch(batchSize = 50, client = prisma_1.default, redis, onlyEventId, stream = "appointments:events") {
    if (!redis)
        throw new Error("Redis es obligatorio para publicar el outbox de citas.");
    const dispatcher = new prisma_appointment_outbox_dispatcher_1.PrismaAppointmentOutboxDispatcher(new redis_appointment_event_publisher_1.RedisAppointmentEventPublisher(redis, stream), new prisma_outbox_notification_consumer_1.PrismaOutboxNotificationConsumer(), client);
    return (await dispatcher.dispatchBatch(batchSize, onlyEventId)).delivered;
}
