import prisma from "@/shared/database/prisma";
import type {
  PayeePaymentConfigurationPort,
  ResolveCollectionPolicyInput,
  ResolvedCollectionPolicy,
} from "../../application/ports/payee-payment-configuration.port";
import { PayeePaymentConnection } from "../../domain/payee-connection";
import { PaymentDomainError } from "../../domain/payment-errors";
import type {
  CollectionPolicyPrecedence,
  CollectionPolicyType,
  PayeeConnectionStatus,
  PayeeScope,
  PaymentEnvironment,
  PaymentProviderType,
} from "../../domain/payment-types";

/**
 * Adaptador de infraestructura tipado para resolver PayeeConnection y CollectionPolicy (D-PAY-13).
 *
 * - Usa los modelos tipados `PayeeConnection` y `CollectionPolicy` de Prisma (sin `as any`).
 * - Evalúa precedencia estricta D-PAY-13: OFFERING > AFFILIATION_PROFESSIONAL > TENANT.
 * - Verifica consistencia entre política y conexión activa.
 * - Propaga cualquier error de infraestructura para no crear holds con datos financieros inválidos.
 */
export class PrismaPayeePaymentConfiguration implements PayeePaymentConfigurationPort {
  async resolvePayeeConnection(
    scope: PayeeScope,
    payeeId: number,
    provider: PaymentProviderType,
    environment: PaymentEnvironment,
  ): Promise<PayeePaymentConnection | null> {
    const rows = await prisma.payeeConnection.findMany({
      where: {
        payeeScope: scope,
        payeeId,
        provider,
        environment,
        status: "ACTIVE",
      },
      orderBy: { updatedAt: "desc" },
      take: 2,
    });

    if (rows.length === 0) return null;
    if (rows.length > 1) {
      throw new PaymentDomainError(
        `Múltiples conexiones activas coinciden con ${scope}:${payeeId}/${provider}/${environment}.`,
      );
    }
    const row = rows[0];

    return new PayeePaymentConnection({
      id: row.id,
      payeeScope: row.payeeScope as PayeeScope,
      payeeId: row.payeeId,
      tenantId: row.tenantId ?? null,
      provider: row.provider as PaymentProviderType,
      merchantId: row.merchantId,
      secretVaultRef: row.secretVaultRef,
      status: row.status as PayeeConnectionStatus,
      scopes: row.scopes ?? [],
      environment: row.environment as PaymentEnvironment,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    });
  }

  async resolveCollectionPolicy(
    input: ResolveCollectionPolicyInput,
  ): Promise<ResolvedCollectionPolicy | null> {
    const candidates = await prisma.collectionPolicy.findMany({
      where: {
        tenantId: input.tenantId,
        isActive: true,
        effectiveFrom: { lte: input.now },
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: input.now } }],
      },
      include: {
        payeeConnection: true,
      },
      orderBy: [{ policyVersion: "desc" }, { createdAt: "desc" }],
    });

    if (candidates.length === 0) {
      return null;
    }

    // Precedencia D-PAY-13 (fail-closed ante múltiples políticas activas del mismo nivel):
    // 1. OFFERING (serviceId coincide)
    // 2. AFFILIATION_PROFESSIONAL (affiliationId + professionalProfileId coinciden)
    // 3. TENANT (sin serviceId ni affiliationId ni professionalProfileId)
    const offeringMatches = candidates.filter(
      (c) => c.precedence === "OFFERING" && c.serviceId === input.serviceId,
    );
    const affiliationMatches =
      offeringMatches.length === 0 && input.affiliationId != null
        ? candidates.filter(
            (c) =>
              c.precedence === "AFFILIATION_PROFESSIONAL" &&
              c.affiliationId === input.affiliationId &&
              c.professionalProfileId === input.professionalProfileId,
          )
        : [];
    const tenantMatches =
      offeringMatches.length === 0 && affiliationMatches.length === 0
        ? candidates.filter(
            (c) =>
              c.precedence === "TENANT" &&
              c.serviceId === null &&
              c.affiliationId === null &&
              c.professionalProfileId === null,
          )
        : [];

    const levelMatches =
      offeringMatches.length > 0
        ? offeringMatches
        : affiliationMatches.length > 0
          ? affiliationMatches
          : tenantMatches;

    if (levelMatches.length === 0) {
      return null;
    }

    if (levelMatches.length > 1) {
      const level = levelMatches[0].precedence;
      console.error(
        `[D-PAY-13 ALERT] Conflicto de políticas activas en nivel ${level} para tenant=${input.tenantId}, service=${input.serviceId}: ${levelMatches.map((m) => m.id).join(", ")}`,
      );
      throw new PaymentDomainError(
        `Conflicto de políticas de cobro activas en el nivel '${level}' (${levelMatches.length} coincidencias). Se rechaza la operación por seguridad.`,
      );
    }

    const selected = levelMatches[0];

    const conn = selected.payeeConnection;
    if (
      !conn ||
      conn.status !== "ACTIVE" ||
      conn.provider !== input.provider ||
      conn.environment !== input.environment
    ) {
      throw new PaymentDomainError(
        `La política de cobro ${selected.id} apunta a una conexión inactiva o incompatible con ${input.provider}/${input.environment}.`,
      );
    }

    if (
      conn.payeeScope !== selected.payeeScope ||
      conn.payeeId !== selected.payeeId
    ) {
      throw new PaymentDomainError(
        `Inconsistencia entre la política de cobro ${selected.id} (${selected.payeeScope}:${selected.payeeId}) y su conexión (${conn.payeeScope}:${conn.payeeId}).`,
      );
    }

    const policyType = selected.policyType as CollectionPolicyType;
    if (
      (selected.payeeScope === "TENANT" && policyType !== "TENANT_COLLECTS") ||
      (selected.payeeScope === "PROFESSIONAL" && policyType !== "PROFESSIONAL_COLLECTS")
    ) {
      throw new PaymentDomainError(
        `Inconsistencia entre payeeScope (${selected.payeeScope}) y policyType (${policyType}) en la política ${selected.id}.`,
      );
    }

    return {
      payeeScope: selected.payeeScope as PayeeScope,
      payeeId: selected.payeeId,
      collectionPolicy: {
        policyType,
        precedence: selected.precedence as CollectionPolicyPrecedence,
        policyVersion: selected.policyVersion,
        collectionAccountId: conn.merchantId,
        effectiveFrom: selected.effectiveFrom,
        effectiveTo: selected.effectiveTo,
        approvedByActorRef: selected.approvedByActorRef,
      },
    };
  }
}
