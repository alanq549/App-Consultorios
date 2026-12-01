import type { TransactionContext } from "@/shared/types/transaction-context";

export interface PaymentUnitOfWorkPort {
  runInTransaction<T>(operation: (tx: TransactionContext) => Promise<T>): Promise<T>;
}
