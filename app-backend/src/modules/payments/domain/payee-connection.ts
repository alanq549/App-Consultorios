import {
  PayeeConnectionStatus,
  PayeeScope,
  PaymentEnvironment,
  PaymentProviderType,
} from "./payment-types";
import { PaymentDomainError } from "./payment-errors";

export interface CreatePayeeConnectionProps {
  id: string;
  payeeScope: PayeeScope;
  payeeId: number;
  tenantId?: number | null;
  provider: PaymentProviderType;
  merchantId: string;
  secretVaultRef: string;
  scopes?: string[];
  environment: PaymentEnvironment;
  now?: Date;
}

export class PayeePaymentConnection {
  readonly id: string;
  readonly payeeScope: PayeeScope;
  readonly payeeId: number;
  readonly tenantId: number | null;
  readonly provider: PaymentProviderType;
  readonly merchantId: string;
  readonly secretVaultRef: string;
  readonly status: PayeeConnectionStatus;
  readonly scopes: readonly string[];
  readonly environment: PaymentEnvironment;
  readonly createdAt: Date;
  readonly updatedAt: Date;

  constructor(props: {
    id: string;
    payeeScope: PayeeScope;
    payeeId: number;
    tenantId: number | null;
    provider: PaymentProviderType;
    merchantId: string;
    secretVaultRef: string;
    status: PayeeConnectionStatus;
    scopes: string[];
    environment: PaymentEnvironment;
    createdAt: Date;
    updatedAt: Date;
  }) {
    if (!props.id || props.id.trim().length === 0) {
      throw new PaymentDomainError("El identificador de la conexión no puede estar vacío.");
    }
    if (!props.merchantId || props.merchantId.trim().length === 0) {
      throw new PaymentDomainError("El merchantId de la cuenta conectada es obligatorio.");
    }
    if (!props.secretVaultRef || props.secretVaultRef.trim().length === 0) {
      throw new PaymentDomainError("La referencia al secreto en vault es obligatoria.");
    }

    this.id = props.id;
    this.payeeScope = props.payeeScope;
    this.payeeId = props.payeeId;
    this.tenantId = props.tenantId ?? null;
    this.provider = props.provider;
    this.merchantId = props.merchantId;
    this.secretVaultRef = props.secretVaultRef;
    this.status = props.status;
    this.scopes = Object.freeze([...props.scopes]);
    this.environment = props.environment;
    this.createdAt = props.createdAt;
    this.updatedAt = props.updatedAt;
  }

  static create(props: CreatePayeeConnectionProps): PayeePaymentConnection {
    const now = props.now ?? new Date();
    return new PayeePaymentConnection({
      id: props.id,
      payeeScope: props.payeeScope,
      payeeId: props.payeeId,
      tenantId: props.tenantId ?? null,
      provider: props.provider,
      merchantId: props.merchantId,
      secretVaultRef: props.secretVaultRef,
      status: "ACTIVE",
      scopes: props.scopes ?? [],
      environment: props.environment,
      createdAt: now,
      updatedAt: now,
    });
  }

  isActive(): boolean {
    return this.status === "ACTIVE";
  }

  canExecuteCheckout(): boolean {
    return this.isActive();
  }
}
