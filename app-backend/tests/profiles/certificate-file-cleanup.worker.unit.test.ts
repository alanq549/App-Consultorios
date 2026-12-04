import { describe, expect, it, vi } from "vitest";
import { CertificateFileCleanupWorker } from "@/modules/profiles/infrastructure/certificate-file-cleanup.worker";

describe("CertificateFileCleanupWorker", () => {
  it("deletes idempotently and acknowledges only with the current lease", async () => {
    const claim = { id: 4, fileReference: "/certificates/file.pdf", attemptCount: 1, leaseToken: "lease-1" };
    const repository = {
      claimBatch: vi.fn().mockResolvedValue([claim]),
      complete: vi.fn().mockResolvedValue(true),
      fail: vi.fn(),
    };
    const storage = { deleteFile: vi.fn().mockResolvedValue(undefined), resolveDownload: vi.fn() };
    const worker = new CertificateFileCleanupWorker(repository, storage);

    await expect(worker.processBatch()).resolves.toEqual({ completed: 1, retried: 0, dead: 0 });
    expect(repository.claimBatch).toHaveBeenCalledWith(20, 60_000);
    expect(storage.deleteFile).toHaveBeenCalledWith(claim.fileReference);
    expect(repository.complete).toHaveBeenCalledWith(claim.id, claim.leaseToken);
    expect(repository.fail).not.toHaveBeenCalled();
  });

  it("records retry with a safe code and never sends an arbitrary message to the alert", async () => {
    const claim = { id: 8, fileReference: "/certificates/file.pdf", attemptCount: 2, leaseToken: "lease-2" };
    const repository = {
      claimBatch: vi.fn().mockResolvedValue([claim]),
      complete: vi.fn(),
      fail: vi.fn().mockResolvedValue("RETRIED"),
    };
    const storage = { deleteFile: vi.fn().mockRejectedValue(new Error("/secret/path token=abc")), resolveDownload: vi.fn() };
    const alert = vi.fn();
    const worker = new CertificateFileCleanupWorker(repository, storage, alert);

    await expect(worker.processBatch()).resolves.toEqual({ completed: 0, retried: 1, dead: 0 });
    expect(repository.fail).toHaveBeenCalledWith(claim.id, claim.leaseToken, claim.attemptCount, "UNKNOWN_CERTIFICATE_CLEANUP_ERROR");
    expect(alert).toHaveBeenCalledWith({ cleanupId: 8, code: "UNKNOWN_CERTIFICATE_CLEANUP_ERROR" });
  });
});
