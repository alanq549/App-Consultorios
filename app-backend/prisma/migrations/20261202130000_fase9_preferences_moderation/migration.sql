BEGIN;

ALTER TABLE "Review" ADD COLUMN "publicationState" TEXT NOT NULL DEFAULT 'PUBLISHED';

CREATE TABLE "ReviewModerationAudit" (
  "id" SERIAL NOT NULL,
  "reviewId" INTEGER NOT NULL,
  "actorUserId" INTEGER NOT NULL,
  "action" TEXT NOT NULL,
  "reasonCode" TEXT NOT NULL,
  "reasonText" TEXT,
  "changedFields" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "previousRating" INTEGER,
  "newRating" INTEGER,
  "previousCommentDigest" TEXT,
  "newCommentDigest" TEXT,
  "commentDigestKeyVersion" INTEGER,
  "commentEvidenceExpiresAt" TIMESTAMPTZ(3),
  "commentEvidencePurgedAt" TIMESTAMPTZ(3),
  "previousState" TEXT NOT NULL,
  "newState" TEXT NOT NULL,
  "occurredAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ReviewModerationAudit_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ReviewModerationAudit_reviewId_occurredAt_idx" ON "ReviewModerationAudit"("reviewId", "occurredAt");
CREATE INDEX "ReviewModerationAudit_commentEvidenceExpiresAt_commentEvidencePurgedAt_idx" ON "ReviewModerationAudit"("commentEvidenceExpiresAt", "commentEvidencePurgedAt");

-- La purga usa una credencial independiente. El login del worker se aprovisiona fuera de la
-- migración y no se comparte con el runtime normal.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'reviews_audit_purger') THEN
    CREATE ROLE reviews_audit_purger NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'reviews_audit_worker') THEN
    CREATE ROLE reviews_audit_worker LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
END $$;
DO $$ DECLARE purger pg_roles%ROWTYPE; worker pg_roles%ROWTYPE; BEGIN
  SELECT * INTO purger FROM pg_roles WHERE rolname = 'reviews_audit_purger';
  SELECT * INTO worker FROM pg_roles WHERE rolname = 'reviews_audit_worker';
  IF purger.rolcanlogin OR purger.rolsuper OR purger.rolcreaterole OR purger.rolcreatedb OR purger.rolinherit OR purger.rolbypassrls THEN
    RAISE EXCEPTION 'reviews_audit_purger exists with unsafe attributes; DBA must provision it as NOLOGIN/NOSUPERUSER/NOCREATEROLE/NOCREATEDB/NOINHERIT/NOBYPASSRLS';
  END IF;
  IF NOT worker.rolcanlogin OR worker.rolsuper OR worker.rolcreaterole OR worker.rolcreatedb OR worker.rolinherit OR worker.rolbypassrls THEN
    RAISE EXCEPTION 'reviews_audit_worker exists with unsafe attributes; DBA must provision it as LOGIN/NOSUPERUSER/NOCREATEROLE/NOCREATEDB/NOBYPASSRLS';
  END IF;
END $$;
-- La cuenta migradora debe poder retirar membresías antiguas; si no puede, la migración aborta
-- y el operador debe eliminar esas membresías antes de reintentar.
DO $$ DECLARE member_role RECORD; BEGIN
  FOR member_role IN
    SELECT member_role_record.rolname
    FROM pg_auth_members membership
    JOIN pg_roles member_role_record ON member_role_record.oid = membership.member
    WHERE membership.roleid = (SELECT oid FROM pg_roles WHERE rolname = 'reviews_audit_purger')
  LOOP
    EXECUTE format('REVOKE reviews_audit_purger FROM %I', member_role.rolname);
  END LOOP;
END $$;

ALTER TABLE "ReviewModerationAudit" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ReviewModerationAudit" FORCE ROW LEVEL SECURITY;
CREATE POLICY "ReviewModerationAudit_insert_only" ON "ReviewModerationAudit"
  FOR INSERT WITH CHECK (true);
CREATE POLICY "ReviewModerationAudit_purge_select" ON "ReviewModerationAudit"
  FOR SELECT TO reviews_audit_purger USING (
    "commentEvidenceExpiresAt" <= CURRENT_TIMESTAMP
    AND "commentEvidencePurgedAt" IS NULL
  );
CREATE POLICY "ReviewModerationAudit_purge_update" ON "ReviewModerationAudit"
  FOR UPDATE TO reviews_audit_purger USING (
    "commentEvidenceExpiresAt" <= CURRENT_TIMESTAMP
    AND "commentEvidencePurgedAt" IS NULL
  ) WITH CHECK (
    "previousCommentDigest" IS NULL AND "newCommentDigest" IS NULL
    AND "commentEvidencePurgedAt" IS NOT NULL
  );

GRANT USAGE ON SCHEMA public TO reviews_audit_purger;
GRANT CREATE ON SCHEMA public TO reviews_audit_purger;
GRANT SELECT ("id", "commentEvidenceExpiresAt", "commentEvidencePurgedAt") ON "ReviewModerationAudit" TO reviews_audit_purger;
GRANT UPDATE ("previousCommentDigest", "newCommentDigest", "commentEvidencePurgedAt") ON "ReviewModerationAudit" TO reviews_audit_purger;
REVOKE ALL ON "ReviewModerationAudit" FROM PUBLIC, reviews_audit_worker;
CREATE OR REPLACE FUNCTION public.purge_expired_review_comment_digests()
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE purged_count INTEGER;
BEGIN
  IF session_user <> 'reviews_audit_worker' THEN
    RAISE EXCEPTION 'purge_expired_review_comment_digests requires the dedicated worker login';
  END IF;
  UPDATE public."ReviewModerationAudit"
  SET "previousCommentDigest" = NULL, "newCommentDigest" = NULL, "commentEvidencePurgedAt" = clock_timestamp()
  WHERE "commentEvidenceExpiresAt" <= clock_timestamp() AND "commentEvidencePurgedAt" IS NULL;
  GET DIAGNOSTICS purged_count = ROW_COUNT;
  RETURN purged_count;
END;
$$;
-- Quitar el EXECUTE predeterminado para PUBLIC mientras la función aún pertenece al migrador.
REVOKE ALL ON FUNCTION public.purge_expired_review_comment_digests() FROM PUBLIC;
GRANT reviews_audit_purger TO CURRENT_USER;
ALTER FUNCTION public.purge_expired_review_comment_digests() OWNER TO reviews_audit_purger;
SET ROLE reviews_audit_purger;
GRANT EXECUTE ON FUNCTION public.purge_expired_review_comment_digests() TO reviews_audit_worker;
RESET ROLE;
REVOKE reviews_audit_purger FROM CURRENT_USER;
REVOKE CREATE ON SCHEMA public FROM reviews_audit_purger;

CREATE TABLE "PersonalPreferences" (
  "id" SERIAL NOT NULL,
  "userId" INTEGER NOT NULL,
  "language" "Language" NOT NULL DEFAULT 'ES',
  "theme" "Theme" NOT NULL DEFAULT 'LIGHT',
  "layout" "LayoutType" NOT NULL DEFAULT 'SIDEBAR',
  "preferences" JSONB NOT NULL DEFAULT '{}',
  "schemaVersion" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PersonalPreferences_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PersonalPreferences_userId_key" ON "PersonalPreferences"("userId");
ALTER TABLE "PersonalPreferences" ADD CONSTRAINT "PersonalPreferences_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "PreferencesBackfillAudit" (
  "id" SERIAL NOT NULL,
  "userId" INTEGER NOT NULL,
  "sourceCustomConfigId" INTEGER NOT NULL,
  "sourceNotificationsValue" BOOLEAN NOT NULL,
  "sourcePreferences" JSONB,
  "sourceLanguage" TEXT NOT NULL,
  "sourceTheme" TEXT NOT NULL,
  "sourceLayout" TEXT NOT NULL,
  "migratedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PreferencesBackfillAudit_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PreferencesBackfillAudit_userId_key" ON "PreferencesBackfillAudit"("userId");

INSERT INTO "PreferencesBackfillAudit" ("userId", "sourceCustomConfigId", "sourceNotificationsValue", "sourcePreferences", "sourceLanguage", "sourceTheme", "sourceLayout")
SELECT "userId", "id", "notificationsEnabled", "preferences", "language"::text, "theme"::text, "layout"::text FROM "CustomConfig"
ON CONFLICT ("userId") DO NOTHING;

INSERT INTO "PersonalPreferences" ("userId", "language", "theme", "layout", "preferences", "schemaVersion", "createdAt", "updatedAt")
SELECT u."id", COALESCE(c."language", 'ES'::"Language"), COALESCE(c."theme", 'LIGHT'::"Theme"), COALESCE(c."layout", 'SIDEBAR'::"LayoutType"), '{}'::jsonb, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "User" u LEFT JOIN "CustomConfig" c ON c."userId" = u."id"
ON CONFLICT ("userId") DO NOTHING;

-- D9-10 classification: only REVIEW_REQUEST is optional email. Booking, welcome and account/system
-- messages are operational and are excluded from the legacy boolean opt-out migration.
-- Evidence stays in PreferencesBackfillAudit; unknown legacy JSON keys are intentionally not activated.
INSERT INTO "NotificationPreference" ("userId", "channel", "type", "enabled", "consentAt", "updatedAt")
SELECT c."userId", 'EMAIL'::"NotificationChannel", t."type"::"NotificationType", false, NULL, CURRENT_TIMESTAMP
FROM "CustomConfig" c
CROSS JOIN (VALUES ('REVIEW_REQUEST')) AS t("type")
WHERE c."notificationsEnabled" = false
ON CONFLICT ("userId", "channel", "type") DO UPDATE SET "enabled" = false, "updatedAt" = CURRENT_TIMESTAMP;

COMMIT;
