"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.runGuestRetentionJob = runGuestRetentionJob;
// src/modules/appointments/appointment.worker.ts
const node_cron_1 = __importDefault(require("node-cron"));
const app_wiring_1 = require("../../src/app.wiring");
const prisma_appointment_outbox_dispatcher_1 = require("./infrastructure/prisma/prisma-appointment-outbox-dispatcher");
const safe_operational_error_code_1 = require("@/shared/observability/safe-operational-error-code");
const background_workers_enabled_1 = require("@/shared/observability/background-workers-enabled");
let outboxSchemaUnavailable = false;
function isMissingOutboxTable(error) {
    if (!error || typeof error !== "object")
        return false;
    const value = error;
    return ((value.code === "P2010" && value.meta?.code === "42P01" && String(value.meta.message).includes('"AppointmentOutboxEvent"')) ||
        (value.code === "P2021" && value.meta?.modelName === "AppointmentOutboxEvent"));
}
function reportOutboxSchemaError(error, job) {
    if (isMissingOutboxTable(error)) {
        if (!outboxSchemaUnavailable) {
            console.error(`[Worker] ${job} pausado: falta AppointmentOutboxEvent. Aplica las migraciones de Prisma con "npx prisma migrate deploy" antes de procesar citas.`);
        }
        outboxSchemaUnavailable = true;
        return;
    }
    console.error(`[Worker] ${job} failed`, {
        code: (0, safe_operational_error_code_1.safeOperationalErrorCode)(error, "UNKNOWN_APPOINTMENT_WORKER_ERROR"),
    });
}
// Cron job para revisar citas cada minuto.
// Es un orquestador de alcance global: procesa las citas de todos los tenants sin asumir un
// tenant por defecto. Las transiciones y escrituras viven en adaptadores/casos de uso.
if ((0, background_workers_enabled_1.backgroundWorkersEnabled)())
    node_cron_1.default.schedule("* * * * * *", async () => {
        if (outboxSchemaUnavailable)
            return;
        try {
            const outboxEvents = await app_wiring_1.appointmentsContainer.processAppointmentOutboxBatch(50);
            if (outboxEvents > 0) {
                console.log(`[Worker] Eventos outbox de citas procesados: ${outboxEvents}`);
            }
        }
        catch (error) {
            reportOutboxSchemaError(error, "outbox de citas");
        }
    });
if ((0, background_workers_enabled_1.backgroundWorkersEnabled)())
    node_cron_1.default.schedule("* * * * *", async () => {
        if (outboxSchemaUnavailable)
            return;
        try {
            const changes = await app_wiring_1.appointmentsContainer.completeAppointmentUseCase.execute();
            if (changes > 0)
                console.log(`✅ ${changes} citas procesadas`);
        }
        catch (error) {
            reportOutboxSchemaError(error, "ciclo de vida de citas");
        }
    });
// Función ejecutable para procesamiento de retención guest por lotes (D0-12)
async function runGuestRetentionJob(batchSize = 50, leaseDurationMinutes = 5) {
    return app_wiring_1.appointmentsContainer.processGuestRetentionBatchUseCase.execute({
        batchSize,
        leaseDurationMinutes,
    });
}
// Cron job para retención y anonimización de datos de invitados (D0-12)
// Se ejecuta periódicamente cada 5 minutos procesando lotes de invitados elegibles y renovando leases
if ((0, background_workers_enabled_1.backgroundWorkersEnabled)())
    node_cron_1.default.schedule("*/5 * * * *", async () => {
        if (!outboxSchemaUnavailable) {
            try {
                const purgedOutbox = await (0, prisma_appointment_outbox_dispatcher_1.purgeAppointmentOutboxBatch)();
                if (purgedOutbox > 0)
                    console.log(`[Worker] Eventos outbox retenidos purgados: ${purgedOutbox}`);
            }
            catch (error) {
                reportOutboxSchemaError(error, "purga de outbox");
            }
        }
        try {
            const result = await runGuestRetentionJob(50, 5);
            if (result.processedCount > 0) {
                console.log(`[Worker] Retención procesada: ${result.anonymizedCount} anonimizados, ${result.skippedCount} omitidos/hold, ${result.failedCount} fallidos`);
            }
        }
        catch (error) {
            console.error("[Worker] guest retention job failed", {
                code: (0, safe_operational_error_code_1.safeOperationalErrorCode)(error, "UNKNOWN_GUEST_RETENTION_ERROR"),
            });
        }
    });
