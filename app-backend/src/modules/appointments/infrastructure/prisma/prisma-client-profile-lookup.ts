import { ClientProfileLookupPort } from "@/modules/appointments/application/ports/client-profile-lookup.port";
import { TransactionContext } from "@/shared/types/transaction-context";
import { extractPrismaClientFromContext } from "@/shared/database/prisma-transaction-context";
import prisma from "@/shared/database/prisma";

export class PrismaClientProfileLookup implements ClientProfileLookupPort {
  async findProfileIdByUserId(
    userId: number,
    tx?: TransactionContext,
  ): Promise<number | null> {
    const db = tx ? extractPrismaClientFromContext(tx) : prisma;
    const clientProfile = await db.clientProfile.findUnique({
      where: { userId },
      select: { id: true },
    });
    return clientProfile ? clientProfile.id : null;
  }
}
