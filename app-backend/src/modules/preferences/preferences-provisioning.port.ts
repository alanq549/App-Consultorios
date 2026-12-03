import type { TransactionContext } from "@/shared/types/transaction-context";
export interface PreferencesProvisioningPort { provision(userId: number, tx: TransactionContext): Promise<void>; }
