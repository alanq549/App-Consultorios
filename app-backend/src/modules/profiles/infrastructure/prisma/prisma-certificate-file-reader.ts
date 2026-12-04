import prisma from "@/shared/database/prisma";
import type { CertificateFileReaderPort } from "../../application/ports/certificate-file-reader.port";

export class PrismaCertificateFileReader implements CertificateFileReaderPort {
  async findFileRecord(certificateId: number) {
    const certificate = await prisma.certificate.findUnique({
      where: { id: certificateId },
      select: { fileUrl: true, profile: { select: { userId: true } } },
    });
    if (!certificate) return null;
    return {
      ownerUserId: certificate.profile.userId,
      fileReference: certificate.fileUrl,
    };
  }
}
