import { PrismaClient } from "@prisma/client";
import prisma from "@/shared/database/prisma";
import { AppError } from "@/shared/errors/AppError";
import type { AppointmentOutboxRedriveAuthorizationPort } from "../../application/ports/appointment-outbox-redrive.port";

export class PrismaOutboxRedriveAuthorization implements AppointmentOutboxRedriveAuthorizationPort {
  constructor(private readonly client: PrismaClient = prisma) {}

  async authorize(actorUserId: number): Promise<{ actorRef: string }> {
    const actor = await this.client.user.findUnique({ where: { id: actorUserId }, select: { id: true, role: true } });
    if (!actor || actor.role !== "ADMIN") throw new AppError("No autorizado para operar el outbox.", 403);
    return { actorRef: `admin:${actor.id}` };
  }
}
