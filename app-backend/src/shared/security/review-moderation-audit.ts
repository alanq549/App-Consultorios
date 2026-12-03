import {createHmac} from "node:crypto";

const TEST_KEY = "portfolio_test_review_moderation_audit_key_v1_only";

function keyAndVersion(): {key: string; version: number} {
  if (process.env.NODE_ENV === "test") return {key: TEST_KEY, version: 1};
  const key = process.env.REVIEW_MODERATION_AUDIT_HMAC_KEY?.trim();
  const rawVersion = process.env.REVIEW_MODERATION_AUDIT_KEY_VERSION ?? "1";
  const version = Number(rawVersion);
  if (!key || Buffer.byteLength(key) < 32) throw new Error("REVIEW_MODERATION_AUDIT_HMAC_KEY must be configured with at least 32 bytes.");
  if (!Number.isSafeInteger(version) || version < 1) throw new Error("REVIEW_MODERATION_AUDIT_KEY_VERSION is invalid.");
  return {key, version};
}

export function digestModerationComment(value: string | null): {digest: string | null; keyVersion: number} {
  const {key, version} = keyAndVersion();
  return {
    digest: value === null ? null : createHmac("sha256", key).update(value, "utf8").digest("hex"),
    keyVersion: version,
  };
}
