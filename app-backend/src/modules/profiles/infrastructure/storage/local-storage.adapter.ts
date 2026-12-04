/// ARCHIVO: src/modules/profiles/infrastructure/storage/local-storage.adapter.ts
import path from "path";
import fs from "fs";
import { StoragePort } from "../../application/ports/storage.port";
import { safeOperationalErrorCode } from "@/shared/observability/safe-operational-error-code";
import { resolveFileStorageRoot } from "@/core/storage/upload";

export class LocalStorageAdapter implements StoragePort {
  async deleteFile(fileUrlOrRelativePath: string): Promise<void> {
    const fileName = path.basename(fileUrlOrRelativePath);
    const filePath = path.join(resolveFileStorageRoot(), "img", "avatars", fileName);

    try {
      if (fs.existsSync(filePath)) {
        await fs.promises.unlink(filePath);
      }
    } catch (err) {
      console.error("[Profiles] local avatar deletion failed", {
        code: safeOperationalErrorCode(err, "UNKNOWN_AVATAR_CLEANUP_ERROR"),
      });
      throw err;
    }
  }
}

