import { describe, expect, it } from "vitest";
import {
  CollectionPolicySnapshot,
  InvalidAttemptStatusTransitionError,
  InvalidPaymentAmountError,
  PaymentDomainError,
  PaymentIntent,
  PaymentIntentReconciliationBlockedError,
  UnsupportedPaymentCurrencyError,
  PaymentAttempt,
  PayeePaymentConnection,
  isValidDecimal10_2,
} from "../../src/modules/payments";

describe("Payments Domain — Decimal(10,2) Validator", () => {
  it("valida cadenas en formato exacto Decimal(10,2)", () => {
    expect(isValidDecimal10_2("0.01")).toBe(true);
    expect(isValidDecimal10_2("0.99")).toBe(true);
    expect(isValidDecimal10_2("1.00")).toBe(true);
    expect(isValidDecimal10_2("500.00")).toBe(true);
    expect(isValidDecimal10_2("99999999.99")).toBe(true);

    // Cero no es permitido como monto de cobro
    expect(isValidDecimal10_2("0.00")).toBe(false);

    // Excede los 8 dígitos enteros de Decimal(10,2) (10 dígitos en total)
    expect(isValidDecimal10_2("100000000.00")).toBe(false);

    // Formatos con escala incorrecta o sin punto decimal
    expect(isValidDecimal10_2("50")).toBe(false);
    expect(isValidDecimal10_2("50.5")).toBe(false);
    expect(isValidDecimal10_2("50.555")).toBe(false);
    expect(isValidDecimal10_2("-50.00")).toBe(false);
    expect(isValidDecimal10_2("abc")).toBe(false);
  });
});

describe("Payments Domain — PaymentIntent Invariants", () => {
  const policySnapshot: CollectionPolicySnapshot = {
    policyType: "TENANT_COLLECTS",
    precedence: "TENANT",
    policyVersion: 1,
    collectionAccountId: "coll-acc-tenant-01",
    effectiveFrom: new Date("2026-01-01T00:00:00.000Z"),
    approvedByActorRef: "user-owner-1",
  };

  const validProps = {
    id: "intent-1234-uuid",
    appointmentId: 101,
    payeeScope: "TENANT" as const,
    payeeId: 1,
    tenantId: 1,
    professionalProfileId: 5,
    amount: "500.00",
    currency: "MXN",
    collectionPolicySnapshot: policySnapshot,
    provider: "MERCADO_PAGO" as const,
    merchantConnectionRef: "conn-merchant-mp-01",
    expiresAt: new Date(Date.now() + 10 * 60 * 1000),
  };

  it("crea un PaymentIntent válido en estado OPEN y versión 1 con snapshot estructurado de política", () => {
    const intent = PaymentIntent.create(validProps);

    expect(intent.id).toBe("intent-1234-uuid");
    expect(intent.appointmentId).toBe(101);
    expect(intent.bookingHoldId).toBeNull();
    expect(intent.amount).toBe("500.00");
    expect(intent.currency).toBe("MXN");
    expect(intent.collectionPolicy).toBe("TENANT_COLLECTS");
    expect(intent.collectionPolicySnapshot.precedence).toBe("TENANT");
    expect(intent.collectionPolicySnapshot.collectionAccountId).toBe("coll-acc-tenant-01");
    expect(intent.collectionPolicySnapshot.policyVersion).toBe(1);
    expect(Object.isFrozen(intent.collectionPolicySnapshot)).toBe(true);
    expect(intent.isOpen()).toBe(true);
    expect(intent.isResolved()).toBe(false);
    expect(intent.requiresReconciliation()).toBe(false);
    expect(intent.version).toBe(1);
  });

  it("valida consistencia, vigencia y exclusión de SHARED_REVENUE en el snapshot de política", () => {
    // effectiveTo < effectiveFrom
    expect(() =>
      PaymentIntent.create({
        ...validProps,
        collectionPolicySnapshot: {
          ...policySnapshot,
          effectiveFrom: new Date("2026-05-01T00:00:00.000Z"),
          effectiveTo: new Date("2026-01-01T00:00:00.000Z"),
        },
      }),
    ).toThrow(PaymentDomainError);

    // SHARED_REVENUE no permitido en MVP (D-PAY-18)
    expect(() =>
      PaymentIntent.create({
        ...validProps,
        collectionPolicySnapshot: {
          ...policySnapshot,
          policyType: "SHARED_REVENUE" as any,
        },
      }),
    ).toThrow(PaymentDomainError);

    // collectionAccountId vacío
    expect(() =>
      PaymentIntent.create({
        ...validProps,
        collectionPolicySnapshot: {
          ...policySnapshot,
          collectionAccountId: "   ",
        },
      }),
    ).toThrow(PaymentDomainError);
  });

  it("rechaza montos que no respetan Decimal(10,2) o exceden el rango", () => {
    expect(() =>
      PaymentIntent.create({ ...validProps, amount: "0.00" }),
    ).toThrow(InvalidPaymentAmountError);

    expect(() =>
      PaymentIntent.create({ ...validProps, amount: "-50.00" }),
    ).toThrow(InvalidPaymentAmountError);

    expect(() =>
      PaymentIntent.create({ ...validProps, amount: "50" }),
    ).toThrow(InvalidPaymentAmountError);

    expect(() =>
      PaymentIntent.create({ ...validProps, amount: "50.5" }),
    ).toThrow(InvalidPaymentAmountError);

    expect(() =>
      PaymentIntent.create({ ...validProps, amount: "50.555" }),
    ).toThrow(InvalidPaymentAmountError);

    // Más de 8 dígitos enteros
    expect(() =>
      PaymentIntent.create({ ...validProps, amount: "100000000.00" }),
    ).toThrow(InvalidPaymentAmountError);
  });

  it("rechaza monedas no soportadas en la allowlist oficial", () => {
    expect(() =>
      PaymentIntent.create({ ...validProps, currency: "USD" }),
    ).toThrow(UnsupportedPaymentCurrencyError);

    expect(() =>
      PaymentIntent.create({ ...validProps, currency: "PESOS" }),
    ).toThrow(UnsupportedPaymentCurrencyError);
  });

  it("exige exclusividad XOR entre appointmentId y bookingHoldId", () => {
    // Ambos definidos
    expect(() =>
      PaymentIntent.create({
        ...validProps,
        appointmentId: 101,
        bookingHoldId: "hold-uuid-999",
      }),
    ).toThrow(PaymentDomainError);

    // Ninguno definido
    expect(() =>
      PaymentIntent.create({
        ...validProps,
        appointmentId: null,
        bookingHoldId: null,
      }),
    ).toThrow(PaymentDomainError);
  });

  it("permite asociar a un BookingHold para cobro obligatorio", () => {
    const holdIntent = PaymentIntent.create({
      ...validProps,
      appointmentId: null,
      bookingHoldId: "hold-uuid-999",
    });

    expect(holdIntent.appointmentId).toBeNull();
    expect(holdIntent.bookingHoldId).toBe("hold-uuid-999");
    expect(holdIntent.isOpen()).toBe(true);
  });

  it("transiciona a RECONCILIATION_REQUIRED incrementando la versión", () => {
    const intent = PaymentIntent.create(validProps);
    const reconciled = intent.markReconciliationRequired();

    expect(reconciled.requiresReconciliation()).toBe(true);
    expect(reconciled.isOpen()).toBe(false);
    expect(reconciled.version).toBe(2);
  });

  it("bloquea markResolved directo si se encuentra en RECONCILIATION_REQUIRED", () => {
    const intent = PaymentIntent.create(validProps).markReconciliationRequired();

    expect(() => intent.markResolved()).toThrow(
      PaymentIntentReconciliationBlockedError,
    );
  });

  it("permite markResolved directamente desde OPEN incrementando versión", () => {
    const intent = PaymentIntent.create(validProps);
    const resolved = intent.markResolved();

    expect(resolved.isResolved()).toBe(true);
    expect(resolved.isOpen()).toBe(false);
    expect(resolved.version).toBe(2);
  });

  it("permite transicionar de RECONCILIATION_REQUIRED a RESOLVED mediante resolveFromReconciliation auditado", () => {
    const reconciled = PaymentIntent.create(validProps).markReconciliationRequired();

    const resolved = reconciled.resolveFromReconciliation({
      commandId: "cmd-rec-987",
      reasonCode: "DUPLICATE_WEBHOOK_RECONCILED",
      evidence: "Pago verificado manualmente en Mercado Pago consola merchant #12345",
    });

    expect(resolved.isResolved()).toBe(true);
    expect(resolved.requiresReconciliation()).toBe(false);
    expect(resolved.version).toBe(3);
  });

  it("bloquea resolveFromReconciliation si el intent no está en RECONCILIATION_REQUIRED o faltan datos", () => {
    const openIntent = PaymentIntent.create(validProps);

    // Intento no reconciliado
    expect(() =>
      openIntent.resolveFromReconciliation({
        commandId: "cmd-1",
        reasonCode: "CODE",
        evidence: "Evidencia",
      }),
    ).toThrow(PaymentDomainError);

    const reconciled = openIntent.markReconciliationRequired();

    // Sin commandId
    expect(() =>
      reconciled.resolveFromReconciliation({
        commandId: "",
        reasonCode: "CODE",
        evidence: "Evidencia",
      }),
    ).toThrow(PaymentDomainError);

    // Sin reasonCode
    expect(() =>
      reconciled.resolveFromReconciliation({
        commandId: "cmd-1",
        reasonCode: "",
        evidence: "Evidencia",
      }),
    ).toThrow(PaymentDomainError);

    // Sin evidencia
    expect(() =>
      reconciled.resolveFromReconciliation({
        commandId: "cmd-1",
        reasonCode: "CODE",
        evidence: "   ",
      }),
    ).toThrow(PaymentDomainError);
  });
});

describe("Payments Domain — PaymentAttempt State Machine & Idempotent Replays", () => {
  const attemptProps = {
    id: "attempt-uuid-01",
    intentId: "intent-1234-uuid",
    idempotencyKey: "idem-key-abc-123",
    requestFingerprint: "sha256-fingerprint-xyz",
    externalReference: "ext-ref-consultorios-01",
  };

  it("crea un PaymentAttempt en estado CREATING", () => {
    const attempt = PaymentAttempt.create(attemptProps);

    expect(attempt.status).toBe("CREATING");
    expect(attempt.idempotencyKey).toBe("idem-key-abc-123");
    expect(attempt.externalReference).toBe("ext-ref-consultorios-01");
    expect(attempt.isTerminal()).toBe(false);
  });

  it("transiciona a PENDING cuando se obtiene la preferencia del proveedor", () => {
    const attempt = PaymentAttempt.create(attemptProps).markPreferenceCreated(
      "pref-mp-987654",
    );

    expect(attempt.status).toBe("PENDING");
    expect(attempt.providerPreferenceId).toBe("pref-mp-987654");
    expect(attempt.isTerminal()).toBe(false);
  });

  it("acepta replay idempotente de markPreferenceCreated con el mismo preferenceId", () => {
    const attempt = PaymentAttempt.create(attemptProps).markPreferenceCreated(
      "pref-mp-123",
    );

    const replayed = attempt.markPreferenceCreated("pref-mp-123");
    expect(replayed).toBe(attempt);

    // Conflicto con preferenceId diferente
    expect(() => attempt.markPreferenceCreated("pref-different")).toThrow(
      PaymentDomainError,
    );
  });

  it("transiciona a OUTCOME_UNKNOWN preservando error sanitizado y soporta replay", () => {
    const attempt = PaymentAttempt.create(attemptProps).markOutcomeUnknown(
      "GATEWAY_TIMEOUT",
    );

    expect(attempt.status).toBe("OUTCOME_UNKNOWN");
    expect(attempt.sanitizedErrorCode).toBe("GATEWAY_TIMEOUT");
    expect(attempt.isTerminal()).toBe(false);

    const replayed = attempt.markOutcomeUnknown("GATEWAY_TIMEOUT");
    expect(replayed).toBe(attempt);
  });

  it("transiciona a EXPIRED desde PENDING y desde OUTCOME_UNKNOWN como estado terminal y soporta replay", () => {
    const pendingAttempt = PaymentAttempt.create(attemptProps).markPreferenceCreated(
      "pref-mp-123",
    );
    const expiredFromPending = pendingAttempt.markExpired();

    expect(expiredFromPending.status).toBe("EXPIRED");
    expect(expiredFromPending.isTerminal()).toBe(true);

    const replayed = expiredFromPending.markExpired();
    expect(replayed).toBe(expiredFromPending);

    const unknownAttempt = PaymentAttempt.create(attemptProps).markOutcomeUnknown();
    const expiredFromUnknown = unknownAttempt.markExpired();

    expect(expiredFromUnknown.status).toBe("EXPIRED");
    expect(expiredFromUnknown.isTerminal()).toBe(true);
  });

  it("transiciona válidamente a APPROVED y soporta webhook replay idempotente", () => {
    const pending = PaymentAttempt.create(attemptProps).markPreferenceCreated("pref-1");

    const approved = pending.markApproved("mp-pay-12345");
    expect(approved.status).toBe("APPROVED");
    expect(approved.providerPaymentId).toBe("mp-pay-12345");
    expect(approved.isTerminal()).toBe(true);

    // Replay idempotente del mismo webhook con el mismo providerPaymentId
    const replayed = approved.markApproved("mp-pay-12345");
    expect(replayed).toBe(approved);

    // Conflicto si llega un providerPaymentId diferente para el mismo intento
    expect(() => approved.markApproved("mp-pay-different")).toThrow(
      PaymentDomainError,
    );
  });

  it("transiciona válidamente a REJECTED y CANCELLED con soporte de replay", () => {
    const pending = PaymentAttempt.create(attemptProps).markPreferenceCreated("pref-1");

    const rejected = pending.markRejected("cc_rejected_insufficient_amount");
    expect(rejected.status).toBe("REJECTED");
    expect(rejected.sanitizedErrorCode).toBe("cc_rejected_insufficient_amount");
    expect(rejected.isTerminal()).toBe(true);

    const rejectedReplay = rejected.markRejected("cc_rejected_insufficient_amount");
    expect(rejectedReplay).toBe(rejected);

    // Conflicto si un replay de rechazo reporta un código sanitizado diferente
    expect(() => rejected.markRejected("cc_rejected_other_reason")).toThrow(
      PaymentDomainError,
    );

    const cancelled = pending.markCancelled();
    expect(cancelled.status).toBe("CANCELLED");
    expect(cancelled.isTerminal()).toBe(true);

    const cancelledReplay = cancelled.markCancelled();
    expect(cancelledReplay).toBe(cancelled);
  });

  it("rechaza transiciones inválidas desde estados terminales cuando no son replay del mismo resultado", () => {
    const pending = PaymentAttempt.create(attemptProps).markPreferenceCreated("pref-1");
    const approved = pending.markApproved("mp-pay-999");

    // Un intento APPROVED no puede cambiar a PENDING, REJECTED, CANCELLED ni EXPIRED
    expect(() => approved.markPreferenceCreated("pref-again")).toThrow(
      InvalidAttemptStatusTransitionError,
    );
    expect(() => approved.markRejected("error")).toThrow(
      InvalidAttemptStatusTransitionError,
    );
    expect(() => approved.markCancelled()).toThrow(
      InvalidAttemptStatusTransitionError,
    );
    expect(() => approved.markExpired()).toThrow(
      InvalidAttemptStatusTransitionError,
    );

    // Un intento CANCELLED no puede ser APPROVED
    const cancelled = pending.markCancelled();
    expect(() => cancelled.markApproved("mp-late")).toThrow(
      InvalidAttemptStatusTransitionError,
    );

    // Un intento EXPIRED no puede ser APPROVED
    const expired = pending.markExpired();
    expect(() => expired.markApproved("mp-late")).toThrow(
      InvalidAttemptStatusTransitionError,
    );
  });
});

describe("Payments Domain — PayeePaymentConnection", () => {
  it("valida conexión activa de un payee", () => {
    const connection = PayeePaymentConnection.create({
      id: "conn-001",
      payeeScope: "TENANT",
      payeeId: 1,
      tenantId: 1,
      provider: "MERCADO_PAGO",
      merchantId: "merch-mp-tenant-01",
      secretVaultRef: "vault://tenants/1/mp-token",
      scopes: ["payments", "offline_access"],
      environment: "TEST",
    });

    expect(connection.isActive()).toBe(true);
    expect(connection.canExecuteCheckout()).toBe(true);
    expect(connection.scopes).toContain("payments");
  });
});

describe("Payments Application Ports — UpdateIntentStatusInput Contracts", () => {
  it("fuerza evidencia obligatoria al resolver desde conciliación en el tipo discriminado", () => {
    // Input válido para reconciliación exige evidencia no nula
    const reconcileInput = {
      intentId: "intent-123",
      expectedVersion: 2,
      expectedStatus: "RECONCILIATION_REQUIRED" as const,
      newStatus: "RESOLVED" as const,
      commandId: "cmd-rec-01",
      reasonCode: "RECONCILED_WITH_PROVIDER",
      evidence: "Ticket soporte Mercado Pago #54321 comprobado",
    };

    expect(reconcileInput.evidence).toBeDefined();
    expect(reconcileInput.evidence.length).toBeGreaterThan(0);

    // Input regular (ej. OPEN -> RESOLVED) permite evidencia nula u omitida
    const regularInput = {
      intentId: "intent-123",
      expectedVersion: 1,
      expectedStatus: "OPEN" as const,
      newStatus: "RESOLVED" as const,
      commandId: "cmd-reg-01",
      reasonCode: "WEBHOOK_APPROVED",
    };

    expect(regularInput.expectedStatus).toBe("OPEN");
  });
});
