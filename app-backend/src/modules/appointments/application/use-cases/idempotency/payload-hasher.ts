import crypto from "crypto";

const MIN_HMAC_SECRET_LENGTH = 32;

export interface CanonicalGuestBookingPayload {
  tenantId: number;
  operation: "create-guest";
  professionalProfileId: number;
  serviceId: number;
  date: string;
  startMin: number;
  notes: string | null;
  guestName: string;
  guestEmail: string | null;
  guestPhone: string | null;
}

function configuredKeyring(): Record<number, string> {
  const raw = process.env.IDEMPOTENCY_HMAC_KEYS;
  if (!raw) {
    // Compatibility during rollout: the existing v1 secret remains a valid key.
    const legacySecret = process.env.IDEMPOTENCY_HMAC_SECRET;
    if (legacySecret !== undefined) return { 1: validateSecret(legacySecret, "IDEMPOTENCY_HMAC_SECRET") };
    return {};
  }
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { throw new Error("IDEMPOTENCY_HMAC_KEYS debe ser un objeto JSON versionado."); }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("IDEMPOTENCY_HMAC_KEYS debe ser un objeto JSON versionado.");
  const result: Record<number, string> = {};
  for (const [key, value] of Object.entries(parsed)) {
    const version = Number(key);
    if (!Number.isSafeInteger(version) || version < 1 || typeof value !== "string") {
      throw new Error("IDEMPOTENCY_HMAC_KEYS contiene una versión o secreto inválido.");
    }
    result[version] = validateSecret(value, `IDEMPOTENCY_HMAC_KEYS[${key}]`);
  }
  const legacySecret = process.env.IDEMPOTENCY_HMAC_SECRET;
  if (legacySecret !== undefined && result[1] && result[1] !== validateSecret(legacySecret, "IDEMPOTENCY_HMAC_SECRET")) {
    throw new Error("IDEMPOTENCY_HMAC_SECRET y la clave v1 de IDEMPOTENCY_HMAC_KEYS no coinciden.");
  }
  return result;
}

function validateSecret(secret: string, source: string): string {
  const normalized = secret.trim();
  if (normalized.length < MIN_HMAC_SECRET_LENGTH) {
    throw new Error(`[Security] ${source} debe tener al menos ${MIN_HMAC_SECRET_LENGTH} caracteres no blancos.`);
  }
  return normalized;
}

export function getActiveHmacSecretVersion(): number {
  const raw = process.env.IDEMPOTENCY_HMAC_ACTIVE_VERSION;
  const version = raw === undefined ? 1 : Number(raw);
  if (!Number.isSafeInteger(version) || version < 1) throw new Error("IDEMPOTENCY_HMAC_ACTIVE_VERSION inválida.");
  getHmacSecretForVersion(version);
  return version;
}

/** Falla rápido al iniciar si la versión activa o cualquier entrada del keyring es inválida. */
export function validateHmacConfiguration(): void {
  const keyring = configuredKeyring();
  if (Object.keys(keyring).length === 0 && process.env.NODE_ENV === "test") return;
  getActiveHmacSecretVersion();
}

/**
 * Obtiene el secreto HMAC para una versión dada.
 * Permite rotación de secretos conservando los antiguos mientras expiran los registros que los usan.
 */
export function getHmacSecretForVersion(version: number): string {
  const secret = configuredKeyring()[version];
  if (secret) return secret;
  if (process.env.NODE_ENV === "test" && version === 1) {
    return "test_idempotency_hmac_secret_v1_configured_explicitly";
  }
  if (version === 1 && process.env.NODE_ENV !== "test") {
    throw new Error(
      "[Security] Configuración insegura rechazada: falta la variable de entorno obligatoria 'IDEMPOTENCY_HMAC_SECRET'. " +
        "No se permite fallback hardcodeado en entornos de ejecución.",
    );
  }
  throw new Error(`Versión de secreto HMAC no soportada o no configurada: ${version}`);
}

/**
 * Serializa de forma canónica y determinística el payload normalizado.
 */
export function serializeCanonicalPayload(payload: CanonicalGuestBookingPayload): string {
  const normalized = {
    tenantId: payload.tenantId,
    operation: payload.operation,
    professionalProfileId: payload.professionalProfileId,
    serviceId: payload.serviceId,
    date: payload.date,
    startMin: payload.startMin,
    notes: payload.notes ?? null,
    guestName: payload.guestName,
    guestEmail: payload.guestEmail ?? null,
    guestPhone: payload.guestPhone ?? null,
  };

  return JSON.stringify(normalized, Object.keys(normalized).sort());
}

/**
 * Calcula el HMAC-SHA-256 sobre la serialización canónica del payload.
 */
export function computePayloadHash(
  payload: CanonicalGuestBookingPayload,
  version = getActiveHmacSecretVersion(),
): { payloadHash: string; version: number } {
  const secret = getHmacSecretForVersion(version);
  const serialized = serializeCanonicalPayload(payload);
  const hmac = crypto.createHmac("sha256", secret).update(serialized).digest("hex");

  return {
    payloadHash: hmac,
    version,
  };
}

