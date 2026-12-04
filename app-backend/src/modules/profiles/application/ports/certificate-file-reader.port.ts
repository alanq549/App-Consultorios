export interface CertificateFileRecord {
  ownerUserId: number;
  fileReference: string;
}

export interface CertificateFileReaderPort {
  findFileRecord(certificateId: number): Promise<CertificateFileRecord | null>;
}
