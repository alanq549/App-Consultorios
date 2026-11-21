import type IORedis from "ioredis";
import type { AppointmentEventPublisher, AppointmentEventEnvelope } from "../../application/ports/appointment-event-publisher.port";

export class RedisAppointmentEventPublisher implements AppointmentEventPublisher {
  constructor(
    private readonly redis: IORedis,
    private readonly stream = "appointments:events",
  ) {}

  async publish(event: AppointmentEventEnvelope): Promise<void> {
    await this.redis.xadd(
      this.stream,
      "*",
      "eventId",
      event.eventId,
      "aggregateId",
      String(event.aggregateId),
      "aggregateVersion",
      String(event.aggregateVersion),
      "eventOrdinal",
      String(event.eventOrdinal),
      "eventType",
      event.eventType,
      "payload",
      JSON.stringify(event.payload),
      "createdAt",
      event.createdAt.toISOString(),
    );
  }
}
