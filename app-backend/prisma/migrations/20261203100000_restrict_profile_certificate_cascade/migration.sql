-- Certificate rows own private files. Prevent DB cascades from deleting those rows without
-- transactionally creating CertificateFileCleanupEvent records first.
BEGIN;
ALTER TABLE "ProfessionalProfile"
  DROP CONSTRAINT "ProfessionalProfile_userId_fkey";

ALTER TABLE "ProfessionalProfile"
  ADD CONSTRAINT "ProfessionalProfile_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Certificate"
  DROP CONSTRAINT "Certificate_profileId_fkey";

ALTER TABLE "Certificate"
  ADD CONSTRAINT "Certificate_profileId_fkey"
  FOREIGN KEY ("profileId") REFERENCES "ProfessionalProfile"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;
