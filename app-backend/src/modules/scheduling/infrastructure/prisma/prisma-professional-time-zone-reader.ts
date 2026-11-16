/// ARCHIVO: src/modules/scheduling/infrastructure/prisma/prisma-professional-time-zone-reader.ts
/// Implementación Prisma del puerto `ProfessionalTimeZoneReader` (contexto Scheduling, Misión 4).
///
/// Lectura simple y tenant-neutral: la zona pertenece al perfil profesional (agenda global, D0-3).
/// No se usa la zona del proceso ni del tenant, y `null` se propaga tal cual (nunca como UTC).

import type { PrismaClient } from "@prisma/client";
import prismaClient from "@/shared/database/prisma";
import type { ProfessionalTimeZoneReader } from "../../application/ports/professional-time-zone-reader.port";

export class PrismaProfessionalTimeZoneReader
  implements ProfessionalTimeZoneReader
{
  constructor(
    private readonly prisma: Pick<PrismaClient, "professionalProfile"> = prismaClient,
  ) {}

  async findTimeZone(profileId: number): Promise<string | null> {
    const profile = await this.prisma.professionalProfile.findUnique({
      where: { id: profileId },
      select: { timeZone: true },
    });

    return profile?.timeZone ?? null;
  }
}
