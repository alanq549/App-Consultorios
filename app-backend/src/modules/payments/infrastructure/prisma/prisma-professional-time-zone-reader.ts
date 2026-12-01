import type {
  ProfessionalHoldSnapshot,
  ProfessionalTimeZoneReaderPort,
} from "../../application/ports/professional-time-zone-reader.port";
import type { TransactionContext } from "@/shared/types/transaction-context";
import { extractPrismaClientFromContext } from "@/shared/database/prisma-transaction-context";
import prisma from "@/shared/database/prisma";

export class PrismaProfessionalTimeZoneReader implements ProfessionalTimeZoneReaderPort {
  async getTimeZone(
    professionalProfileId: number,
    tx?: TransactionContext,
  ): Promise<string> {
    const db = tx ? extractPrismaClientFromContext(tx) : prisma;
    const profile = await db.professionalProfile.findUnique({
      where: { id: professionalProfileId },
      select: { timeZone: true },
    });
    return profile?.timeZone ?? "America/Mexico_City";
  }

  async getProfessionalSnapshot(
    professionalProfileId: number,
    tx?: TransactionContext,
  ): Promise<ProfessionalHoldSnapshot | null> {
    const db = tx ? extractPrismaClientFromContext(tx) : prisma;
    const profile = await db.professionalProfile.findUnique({
      where: { id: professionalProfileId },
      select: { timeZone: true, name: true, lastName: true },
    });
    if (!profile) return null;
    return {
      timeZone: profile.timeZone ?? "America/Mexico_City",
      name: profile.name,
      lastName: profile.lastName,
    };
  }
}
