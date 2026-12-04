"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.CertificateFileCleanupWorker = void 0;
exports.processCertificateFileCleanupBatch = processCertificateFileCleanupBatch;
const node_cron_1 = __importDefault(require("node-cron"));
const prisma_1 = __importDefault(require("../../../src/shared/database/prisma"));
const background_workers_enabled_1 = require("@/shared/observability/background-workers-enabled");
const safe_operational_error_code_1 = require("@/shared/observability/safe-operational-error-code");
const prisma_certificate_file_cleanup_repository_1 = require("./prisma/prisma-certificate-file-cleanup-repository");
const local_certificate_file_storage_adapter_1 = require("./storage/local-certificate-file-storage.adapter");
const repository = new prisma_certificate_file_cleanup_repository_1.PrismaCertificateFileCleanupRepository(prisma_1.default);
const storage = new local_certificate_file_storage_adapter_1.LocalCertificateFileStorageAdapter();
let running = false;
class CertificateFileCleanupWorker {
    constructor(repositoryPort, storagePort, alert = (fields) => console.error("[Profiles] certificate cleanup attempt failed", fields)) {
        this.repositoryPort = repositoryPort;
        this.storagePort = storagePort;
        this.alert = alert;
    }
    async processBatch(limit = 20) {
        const claims = await this.repositoryPort.claimBatch(limit, 60000);
        let completed = 0;
        let retried = 0;
        let dead = 0;
        for (const claim of claims) {
            try {
                await this.storagePort.deleteFile(claim.fileReference);
                if (await this.repositoryPort.complete(claim.id, claim.leaseToken))
                    completed++;
            }
            catch (error) {
                const code = (0, safe_operational_error_code_1.safeOperationalErrorCode)(error, "UNKNOWN_CERTIFICATE_CLEANUP_ERROR");
                const failure = await this.repositoryPort.fail(claim.id, claim.leaseToken, claim.attemptCount, code);
                if (failure === "RETRIED")
                    retried++;
                if (failure === "DEAD")
                    dead++;
                this.alert({
                    cleanupId: claim.id,
                    code,
                });
            }
        }
        return { completed, retried, dead };
    }
}
exports.CertificateFileCleanupWorker = CertificateFileCleanupWorker;
const worker = new CertificateFileCleanupWorker(repository, storage);
async function processCertificateFileCleanupBatch(limit = 20) {
    return worker.processBatch(limit);
}
if ((0, background_workers_enabled_1.backgroundWorkersEnabled)())
    node_cron_1.default.schedule("*/10 * * * * *", async () => {
        if (running)
            return;
        running = true;
        try {
            const result = await worker.processBatch();
            if (result.completed || result.retried || result.dead)
                console.info("[Profiles] certificate cleanup batch", result);
        }
        catch (error) {
            console.error("[Profiles] certificate cleanup batch failed", {
                code: (0, safe_operational_error_code_1.safeOperationalErrorCode)(error, "UNKNOWN_CERTIFICATE_CLEANUP_ERROR"),
            });
        }
        finally {
            running = false;
        }
    });
