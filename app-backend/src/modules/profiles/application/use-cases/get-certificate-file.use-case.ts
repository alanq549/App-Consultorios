import type { CertificateFileReaderPort } from "../ports/certificate-file-reader.port";
import type { CertificateFileStoragePort } from "../ports/certificate-file-storage.port";
import {
  CertificateNotFoundError,
  UnauthorizedProfileAccessError,
} from "../../domain/profile-errors";

export class GetCertificateFileUseCase {
  constructor(
    private readonly certificateFiles: CertificateFileReaderPort,
    private readonly storage: CertificateFileStoragePort,
  ) {}

  async execute(userId: number, certificateId: number): Promise<{ filePath: string; fileName: string }> {
    const certificate = await this.certificateFiles.findFileRecord(certificateId);
    if (!certificate) throw new CertificateNotFoundError("Certificado no encontrado");

    if (certificate.ownerUserId !== userId) {
      throw new UnauthorizedProfileAccessError("No autorizado para ver este certificado");
    }

    const file = await this.storage.resolveDownload(certificate.fileReference);
    if (!file) throw new CertificateNotFoundError("El archivo del certificado no existe");
    return file;
  }
}
