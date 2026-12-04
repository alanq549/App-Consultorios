import { PrismaClient } from "@prisma/client";
import prisma from "@/shared/database/prisma";
import type IORedis from "ioredis";
import { PrismaAppointmentOutboxDispatcher } from "./infrastructure/prisma/prisma-appointment-outbox-dispatcher";
import { RedisAppointmentEventPublisher } from "./infrastructure/redis/redis-appointment-event-publisher";
import { PrismaOutboxNotificationConsumer } from "@/modules/notifications/infrastructure/appointments/prisma-outbox-notification-consumer";

/** Processes an outbox batch. A Redis client is mandatory in production so publication cannot silently disappear. */
export async function processAppointmentOutboxBatch(
  batchSize = 50,
  client: PrismaClient = prisma,
  redis?: IORedis,
  onlyEventId?: number,
  stream = "appointments:events",
): Promise<number> {
  if (!redis) throw new Error("Redis es obligatorio para publicar el outbox de citas.");
  const dispatcher = new PrismaAppointmentOutboxDispatcher(
    new RedisAppointmentEventPublisher(redis, stream),
    new PrismaOutboxNotificationConsumer(),
    client,
  );
  return (await dispatcher.dispatchBatch(batchSize, onlyEventId)).delivered;
}
