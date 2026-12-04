export interface CertificateDownloadFile {
  filePath: string;
  fileName: string;
}

export interface CertificateFileStoragePort {
  resolveDownload(fileReference: string): Promise<CertificateDownloadFile | null>;
  deleteFile(fileReference: string): Promise<void>;
}
