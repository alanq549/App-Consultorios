import { describe, expect, it, vi } from "vitest";
import { runGuestRetentionJob } from "@/modules/appointments/appointment.worker";
import { appointmentsContainer } from "@/app.wiring";

describe("Worker de Retención Guest (D0-12)", () => {
  it("runGuestRetentionJob delega la ejecución al caso de uso de retención con batchSize y leaseDurationMinutes", async () => {
    const executeSpy = vi
      .spyOn(appointmentsContainer.processGuestRetentionBatchUseCase, "execute")
      .mockResolvedValueOnce({
        processedCount: 2,
        anonymizedCount: 2,
        failedCount: 0,
        skippedCount: 0,
      });

    const result = await runGuestRetentionJob(25, 10);

    expect(executeSpy).toHaveBeenCalledWith({
      batchSize: 25,
      leaseDurationMinutes: 10,
    });
    expect(result.anonymizedCount).toBe(2);
  });
});
