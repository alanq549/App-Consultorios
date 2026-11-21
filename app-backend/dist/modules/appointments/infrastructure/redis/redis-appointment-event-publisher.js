"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.RedisAppointmentEventPublisher = void 0;
class RedisAppointmentEventPublisher {
    constructor(redis, stream = "appointments:events") {
        this.redis = redis;
        this.stream = stream;
    }
    async publish(event) {
        await this.redis.xadd(this.stream, "*", "eventId", event.eventId, "aggregateId", String(event.aggregateId), "aggregateVersion", String(event.aggregateVersion), "eventOrdinal", String(event.eventOrdinal), "eventType", event.eventType, "payload", JSON.stringify(event.payload), "createdAt", event.createdAt.toISOString());
    }
}
exports.RedisAppointmentEventPublisher = RedisAppointmentEventPublisher;
