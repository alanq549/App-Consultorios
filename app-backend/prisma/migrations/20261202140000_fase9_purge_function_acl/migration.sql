BEGIN;

-- Repair deployments of the previous migration: revoke PUBLIC using the actual function owner.
GRANT reviews_audit_purger TO CURRENT_USER;
SET ROLE reviews_audit_purger;
REVOKE ALL ON FUNCTION public.purge_expired_review_comment_digests() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.purge_expired_review_comment_digests() TO reviews_audit_worker;
RESET ROLE;
REVOKE reviews_audit_purger FROM CURRENT_USER;

COMMIT;
