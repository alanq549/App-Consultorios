import type { PaymentUnitOfWorkPort } from "../../application/ports/payment-unit-of-work.port";
import type { TransactionContext } from "@/shared/types/transaction-context";
import { PrismaTransactionRunner } from "@/shared/database/prisma-transaction-context";
import prisma from "@/shared/database/prisma";
import type { PrismaClient } from "@prisma/client";

export class PrismaPaymentUnitOfWork implements PaymentUnitOfWorkPort {
  private readonly runner: PrismaTransactionRunner;

  constructor(client: PrismaClient = prisma) {
    this.runner = new PrismaTransactionRunner(client);
  }

  async runInTransaction<T>(operation: (tx: TransactionContext) => Promise<T>): Promise<T> {
    return this.runner.run(operation);
  }
}
