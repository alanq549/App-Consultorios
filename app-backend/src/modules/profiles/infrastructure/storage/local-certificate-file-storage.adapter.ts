import fs from "node:fs";
import path from "node:path";
import type { CertificateFileStoragePort } from "../../application/ports/certificate-file-storage.port";
import { resolveFileStorageRoot } from "@/core/storage/upload";

export class LocalCertificateFileStorageAdapter implements CertificateFileStoragePort {
  private resolvePath(fileReference: string): { filePath: string; fileName: string } {
    const fileName = path.basename(fileReference);
    const root = path.resolve(resolveFileStorageRoot(), "certificates");
    const filePath = path.resolve(root, fileName);
    if (!fileName || fileName === "." || !filePath.startsWith(`${root}${path.sep}`)) {
      throw new Error("INVALID_CERTIFICATE_FILE_REFERENCE");
    }
    return { filePath, fileName };
  }

  async resolveDownload(fileReference: string) {
    const file = this.resolvePath(fileReference);
    return fs.existsSync(file.filePath) ? file : null;
  }

  async deleteFile(fileReference: string): Promise<void> {
    const { filePath } = this.resolvePath(fileReference);
    try {
      await fs.promises.unlink(filePath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code === "ENOENT") return;
      throw error;
    }
  }
}
