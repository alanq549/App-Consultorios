import { PayeePaymentConnection } from "../../domain/payee-connection";
import {
  CollectionPolicySnapshot,
  PayeeScope,
  PaymentEnvironment,
  PaymentProviderType,
} from "../../domain/payment-types";

export interface ResolveCollectionPolicyInput {
  tenantId: number;
  serviceId: number;
  professionalProfileId: number;
  affiliationId?: number | null;
  provider: PaymentProviderType;
  environment: PaymentEnvironment;
  now: Date;
}

export interface ResolvedCollectionPolicy {
  payeeScope: PayeeScope;
  payeeId: number;
  collectionPolicy: CollectionPolicySnapshot;
}

export interface PayeePaymentConfigurationPort {
  resolvePayeeConnection(
    scope: PayeeScope,
    payeeId: number,
    provider: PaymentProviderType,
    environment: PaymentEnvironment,
  ): Promise<PayeePaymentConnection | null>;

  resolveCollectionPolicy?(
    input: ResolveCollectionPolicyInput,
  ): Promise<ResolvedCollectionPolicy | null>;
}
