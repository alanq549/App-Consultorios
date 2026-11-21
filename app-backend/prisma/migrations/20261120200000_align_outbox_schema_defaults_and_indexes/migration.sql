-- Keep the live schema aligned with Prisma's canonical defaults and generated index names.
ALTER TABLE "AppointmentOutboxEvent"
  ALTER COLUMN "aggregateVersion" DROP DEFAULT;

ALTER INDEX "AppointmentOutboxEvent_aggregateId_aggregateVersion_eventOrdina"
  RENAME TO "AppointmentOutboxEvent_aggregateId_aggregateVersion_eventOr_key";

ALTER INDEX "AppointmentOutboxEvent_aggregateId_aggregateVersion_eventType_k"
  RENAME TO "AppointmentOutboxEvent_aggregateId_aggregateVersion_eventTy_key";
