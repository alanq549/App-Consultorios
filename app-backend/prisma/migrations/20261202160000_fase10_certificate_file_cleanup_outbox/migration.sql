CREATE TYPE "CertificateFileCleanupStatus" AS ENUM ('PENDING', 'LEASED', 'DONE', 'DEAD');

CREATE TABLE "CertificateFileCleanupEvent" (
    "id" SERIAL NOT NULL,
    "certificateId" INTEGER NOT NULL,
    "fileReference" TEXT NOT NULL,
    "requestedByUserId" INTEGER NOT NULL,
    "status" "CertificateFileCleanupStatus" NOT NULL DEFAULT 'PENDING',
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leaseToken" TEXT,
    "leaseUntil" TIMESTAMP(3),
    "lastErrorCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    CONSTRAINT "CertificateFileCleanupEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CertificateFileCleanupEvent_status_nextAttemptAt_leaseUntil_idx"
ON "CertificateFileCleanupEvent"("status", "nextAttemptAt", "leaseUntil");

CREATE INDEX "CertificateFileCleanupEvent_certificateId_createdAt_idx"
ON "CertificateFileCleanupEvent"("certificateId", "createdAt");
