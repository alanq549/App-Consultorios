// src/modules/appointments/appointment.worker.ts
import cron from "node-cron";
import { appointmentsContainer } from "@/app.wiring";
import { purgeAppointmentOutboxBatch } from "./infrastructure/prisma/prisma-appointment-outbox-dispatcher";
import { safeOperationalErrorCode } from "@/shared/observability/safe-operational-error-code";
import { backgroundWorkersEnabled } from "@/shared/observability/background-workers-enabled";

let outboxSchemaUnavailable = false;

function isMissingOutboxTable(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const value = error as { code?: unknown; meta?: { code?: unknown; message?: unknown; modelName?: unknown } };
  return (
    (value.code === "P2010" && value.meta?.code === "42P01" && String(value.meta.message).includes('"AppointmentOutboxEvent"')) ||
    (value.code === "P2021" && value.meta?.modelName === "AppointmentOutboxEvent")
  );
}

function reportOutboxSchemaError(error: unknown, job: string): void {
  if (isMissingOutboxTable(error)) {
    if (!outboxSchemaUnavailable) {
      console.error(`[Worker] ${job} pausado: falta AppointmentOutboxEvent. Aplica las migraciones de Prisma con "npx prisma migrate deploy" antes de procesar citas.`);
    }
    outboxSchemaUnavailable = true;
    return;
  }
  console.error(`[Worker] ${job} failed`, {
    code: safeOperationalErrorCode(error, "UNKNOWN_APPOINTMENT_WORKER_ERROR"),
  });
}




// Cron job para revisar citas cada minuto.
// Es un orquestador de alcance global: procesa las citas de todos los tenants sin asumir un
// tenant por defecto. Las transiciones y escrituras viven en adaptadores/casos de uso.
if (backgroundWorkersEnabled()) cron.schedule("* * * * * *", async () => {
  if (outboxSchemaUnavailable) return;
  try {
    const outboxEvents = await appointmentsContainer.processAppointmentOutboxBatch(50);
    if (outboxEvents > 0) {
      console.log(`[Worker] Eventos outbox de citas procesados: ${outboxEvents}`);
    }

  } catch (error) {
    reportOutboxSchemaError(error, "outbox de citas");
  }
});

if (backgroundWorkersEnabled()) cron.schedule("* * * * *", async () => {
  if (outboxSchemaUnavailable) return;
  try {
    const changes = await appointmentsContainer.completeAppointmentUseCase.execute();
    if (changes > 0) console.log(`✅ ${changes} citas procesadas`);
  } catch (error) {
    reportOutboxSchemaError(error, "ciclo de vida de citas");
  }
});

// Función ejecutable para procesamiento de retención guest por lotes (D0-12)
export async function runGuestRetentionJob(batchSize = 50, leaseDurationMinutes = 5) {
  return appointmentsContainer.processGuestRetentionBatchUseCase.execute({
    batchSize,
    leaseDurationMinutes,
  });
}

// Cron job para retención y anonimización de datos de invitados (D0-12)
// Se ejecuta periódicamente cada 5 minutos procesando lotes de invitados elegibles y renovando leases
if (backgroundWorkersEnabled()) cron.schedule("*/5 * * * *", async () => {
  if (!outboxSchemaUnavailable) {
    try {
      const purgedOutbox = await purgeAppointmentOutboxBatch();
      if (purgedOutbox > 0) console.log(`[Worker] Eventos outbox retenidos purgados: ${purgedOutbox}`);
    } catch (error) {
      reportOutboxSchemaError(error, "purga de outbox");
    }
  }
  try {
    const result = await runGuestRetentionJob(50, 5);
    if (result.processedCount > 0) {
      console.log(
        `[Worker] Retención procesada: ${result.anonymizedCount} anonimizados, ${result.skippedCount} omitidos/hold, ${result.failedCount} fallidos`,
      );
    }
  } catch (error) {
    console.error("[Worker] guest retention job failed", {
      code: safeOperationalErrorCode(error, "UNKNOWN_GUEST_RETENTION_ERROR"),
    });
  }
});

