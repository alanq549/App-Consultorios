export interface CertificateFileCleanupClaim {
  id: number;
  fileReference: string;
  attemptCount: number;
  leaseToken: string;
}

export interface CertificateFileCleanupRepositoryPort {
  claimBatch(limit: number, leaseMs: number): Promise<CertificateFileCleanupClaim[]>;
  complete(id: number, leaseToken: string): Promise<boolean>;
  fail(id: number, leaseToken: string, attemptCount: number, errorCode: string): Promise<"RETRIED" | "DEAD" | "FENCED">;
}
