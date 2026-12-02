import api from "./axios";

export type BookingHoldResponse = {
  id: string;
  holdToken?: string;
  status: "HELD" | "EXPIRY_PENDING" | "CONSUMED" | "EXPIRED";
  heldExpiresAt: string;
  expiryPendingUntil: string;
  version: number;
  slot: {
    professionalProfileId: number;
    serviceId: number;
    civilDate: string;
    startMin: number;
    endMin: number;
  };
  commercialSnapshot: {
    serviceName: string;
    price: string;
    currency: "MXN";
  };
};

export type BookingHoldPaymentState = {
  attemptStatus: "CREATING" | "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED" | "EXPIRED" | "OUTCOME_UNKNOWN";
  eligibilityStatus: "OPEN" | "RESOLVED" | "RECONCILIATION_REQUIRED";
} | null;

export type BookingHoldStatusResponse = BookingHoldResponse & {
  payment: BookingHoldPaymentState;
};

export type BookingCheckoutResponse = {
  checkoutUrl: string;
  expiresAt: string;
};

type BookingHoldRequest = Omit<Parameters<typeof createBookingHold>[0], "idempotencyKey">;

type PendingHoldAttempt = {
  scope: string;
  fingerprint: string;
  idempotencyKey: string;
  createdAt: number;
  input?: BookingHoldRequest;
  holdId?: string;
};

const PENDING_HOLD_ATTEMPTS_STORAGE_KEY = "payments:pending-hold-attempts:v1";
const memoryPendingHoldAttempts = new Map<string, PendingHoldAttempt>();

function holdAttemptFingerprint(input: BookingHoldRequest): string {
  return JSON.stringify({
    professionalProfileId: input.professionalProfileId,
    serviceId: input.serviceId,
    date: input.date,
    startMin: input.startMin,
    guestName: input.guestName?.trim() ?? null,
    guestEmail: input.guestEmail?.trim().toLowerCase() ?? null,
    guestPhone: input.guestPhone?.trim() ?? null,
  });
}

function readPendingHoldAttempts(): PendingHoldAttempt[] {
  if (typeof window === "undefined") return [...memoryPendingHoldAttempts.values()];
  try {
    const stored = window.sessionStorage.getItem(PENDING_HOLD_ATTEMPTS_STORAGE_KEY);
    const parsed: unknown = stored ? JSON.parse(stored) : [];
    if (!Array.isArray(parsed)) return [...memoryPendingHoldAttempts.values()];
    const restored = parsed.filter((value): value is PendingHoldAttempt => {
      if (!value || typeof value !== "object") return false;
      const attempt = value as Partial<PendingHoldAttempt>;
      return typeof attempt.scope === "string" &&
        typeof attempt.fingerprint === "string" &&
        typeof attempt.idempotencyKey === "string" &&
        typeof attempt.createdAt === "number" &&
        (attempt.input === undefined || typeof attempt.input === "object");
    });
    return [...new Map([
      ...[...memoryPendingHoldAttempts.values(), ...restored].map((attempt) => [`${attempt.scope}:${attempt.fingerprint}`, attempt] as const),
    ]).values()];
  } catch {
    return [...memoryPendingHoldAttempts.values()];
  }
}

function writePendingHoldAttempts(attempts: PendingHoldAttempt[]): void {
  memoryPendingHoldAttempts.clear();
  attempts.forEach((attempt) => memoryPendingHoldAttempts.set(`${attempt.scope}:${attempt.fingerprint}`, attempt));
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(PENDING_HOLD_ATTEMPTS_STORAGE_KEY, JSON.stringify(attempts));
  } catch {
    // The in-memory entry still protects retries during this page lifetime.
  }
}

function pendingHoldAttempt(input: BookingHoldRequest, scope: string): PendingHoldAttempt {
  const fingerprint = holdAttemptFingerprint(input);
  const active = readPendingHoldAttempts();
  const existing = active.find((attempt) => attempt.scope === scope && attempt.fingerprint === fingerprint);
  if (existing) {
    const resumed = { ...existing, input };
    writePendingHoldAttempts(active.map((attempt) => attempt === existing ? resumed : attempt));
    return resumed;
  }
  const created = { scope, fingerprint, idempotencyKey: createIdempotencyKey(), createdAt: Date.now(), input };
  writePendingHoldAttempts([...active, created]);
  return created;
}

export async function createOrResumeBookingHold(
  input: BookingHoldRequest,
  scope: string,
): Promise<BookingHoldResponse> {
  const attempt = pendingHoldAttempt(input, scope);
  const hold = await createBookingHold({ ...input, idempotencyKey: attempt.idempotencyKey });
  rememberBookingHoldId(input, scope, hold.id);
  return hold;
}

function rememberBookingHoldId(input: BookingHoldRequest, scope: string, holdId: string): void {
  const fingerprint = holdAttemptFingerprint(input);
  const attempts = readPendingHoldAttempts().map((attempt) =>
    attempt.scope === scope && attempt.fingerprint === fingerprint ? { ...attempt, input, holdId } : attempt,
  );
  writePendingHoldAttempts(attempts);
}

export function forgetBookingHoldAttempt(input: BookingHoldRequest, scope: string): void {
  const fingerprint = holdAttemptFingerprint(input);
  writePendingHoldAttempts(readPendingHoldAttempts().filter((attempt) => !(attempt.scope === scope && attempt.fingerprint === fingerprint)));
}

export async function recoverBookingHoldFromReturn(
  holdId: string,
  scope: string,
): Promise<{ hold: BookingHoldResponse; current: BookingHoldStatusResponse }> {
  const attempt = readPendingHoldAttempts().find((entry) => entry.scope === scope && entry.holdId === holdId);
  if (!attempt?.input) {
    if (scope !== "guest") {
      const current = await getBookingHoldStatus(holdId);
      return { hold: current, current };
    }
    throw new Error("No hay un intento de reserva guardado para este retorno.");
  }
  const hold = await createBookingHold({ ...attempt.input, idempotencyKey: attempt.idempotencyKey });
  if (hold.id !== holdId) throw new Error("El backend devolvió un hold distinto al del retorno.");
  const current = await getBookingHoldStatus(holdId, hold.holdToken);
  if (current.status === "CONSUMED" || current.status === "EXPIRED") {
    forgetBookingHoldAttempt(attempt.input, scope);
  }
  return { hold, current };
}

export async function createBookingHold(input: {
  professionalProfileId: number;
  serviceId: number;
  date: string;
  startMin: number;
  idempotencyKey: string;
  guestName?: string;
  guestEmail?: string;
  guestPhone?: string;
}): Promise<BookingHoldResponse> {
  const { data } = await api.post<{ success: boolean; data: BookingHoldResponse }>(
    "/payments/holds",
    input,
  );
  return data.data;
}

export async function createBookingHoldCheckout(
  holdId: string,
  holdToken?: string,
): Promise<BookingCheckoutResponse> {
  const { data } = await api.post<{ success: boolean; data: BookingCheckoutResponse }>(
    `/payments/holds/${encodeURIComponent(holdId)}/checkout`,
    {},
    holdToken
      ? { headers: { "X-Hold-Token": holdToken } }
      : undefined,
  );
  return data.data;
}

export async function getBookingHoldStatus(holdId: string, holdToken?: string): Promise<BookingHoldStatusResponse> {
  const { data } = await api.get<{ success: boolean; data: BookingHoldStatusResponse }>(
    `/payments/holds/${encodeURIComponent(holdId)}`,
    holdToken ? { headers: { "X-Hold-Token": holdToken } } : undefined,
  );
  return data.data;
}

export function createIdempotencyKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = "";
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
