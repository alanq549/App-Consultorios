import { Prisma, PrismaClient } from "@prisma/client";
import prisma from "@/shared/database/prisma";
import type { AppointmentUnitOfWork } from "../../application/ports/appointment-unit-of-work.port";
import type { TransactionContext } from "@/shared/types/transaction-context";
import { createPrismaTransactionContext } from "@/shared/database/prisma-transaction-context";
import { APPOINTMENT_TRANSACTION_TIMEOUT_MS } from "./appointment-transaction-policy";

/** PostgreSQL READ COMMITTED transaction adapter for reservation use cases. */
export class PrismaAppointmentUnitOfWork implements AppointmentUnitOfWork {
  constructor(private readonly client: PrismaClient = prisma) {}

  async run<T>(work: (tx: TransactionContext) => Promise<T>): Promise<T> {
    return this.client.$transaction(
      async (tx: Prisma.TransactionClient) => work(createPrismaTransactionContext(tx)),
      {
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
        timeout: APPOINTMENT_TRANSACTION_TIMEOUT_MS,
      },
    );
  }
}
