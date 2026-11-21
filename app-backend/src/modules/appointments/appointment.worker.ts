// src/modules/appointments/appointment.worker.ts
import cron from "node-cron";
import { appointmentsContainer } from "@/app.wiring";
import { purgeAppointmentOutboxBatch } from "./infrastructure/prisma/prisma-appointment-outbox-dispatcher";

/* import { Queue, Worker } from "bullmq";
import IORedis from "ioredis";

// Creamos la conexión con la URL de Upstash
const connection = new IORedis(process.env.REDIS_URL!, {
  maxRetriesPerRequest: null, // 🔹 obligatorio para BullMQ
  enableReadyCheck: true,     // 🔹 recomendable con Upstash
}) as any;

// Cola de appointments
export const appointmentQueue = new Queue("appointments", { connection });

// Worker que procesa los jobs
new Worker(
  "appointments",
  async (job) => {
    if (job.name.startsWith("cancel")) {
      await prisma.appointment.update({
        where: { id: job.data.id },
        data: { status: "CANCELLED" },
      });
      console.log(`[Worker] Cita cancelada: ${job.data.id}`);
    }
    if (job.name.startsWith("complete")) {
      await prisma.appointment.update({
        where: { id: job.data.id },
        data: { status: "COMPLETED" },
      });
      console.log(`[Worker] Cita completada: ${job.data.id}`);
    }
  },
  { connection }
);

console.log("🟢 Worker de citas iniciado, escuchando jobs...");
 */


// Cron job para revisar citas cada minuto.
// Es un orquestador de alcance global: procesa las citas de todos los tenants sin asumir un
// tenant por defecto. La lógica vive en `processAppointmentLifecycle` para poder probarse.
cron.schedule("* * * * * *", async () => {
  try {
    const outboxEvents = await appointmentsContainer.processAppointmentOutboxBatch(50);
    if (outboxEvents > 0) {
      console.log(`[Worker] Eventos outbox de citas procesados: ${outboxEvents}`);
    }

  } catch (error) {
    console.error("❌ Error al procesar el outbox de citas", error)
  }
})

cron.schedule("* * * * *", async () => {
  try {
    const changes = await appointmentsContainer.completeAppointmentUseCase.execute();
    if (changes > 0) console.log(`✅ ${changes} citas procesadas`);
  } catch (error) {
    console.error("❌ Error al procesar el ciclo de vida de las citas", error);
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
cron.schedule("*/5 * * * *", async () => {
  try {
    const purgedOutbox = await purgeAppointmentOutboxBatch();
    if (purgedOutbox > 0) console.log(`[Worker] Eventos outbox retenidos purgados: ${purgedOutbox}`);
    const result = await runGuestRetentionJob(50, 5);
    if (result.processedCount > 0) {
      console.log(
        `[Worker] Retención procesada: ${result.anonymizedCount} anonimizados, ${result.skippedCount} omitidos/hold, ${result.failedCount} fallidos`,
      );
    }
  } catch (error) {
    console.error("❌ Error en job de retención de invitados:", error);
  }
});

