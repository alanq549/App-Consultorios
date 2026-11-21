import type { TransactionRunner } from "@/shared/types/transaction-context";

/** Atomic unit of work shared by reservation locks, contexts, repositories and idempotency. */
export interface AppointmentUnitOfWork extends TransactionRunner {}
