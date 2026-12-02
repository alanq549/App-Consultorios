import prisma from "@/shared/database/prisma";
import type { NotificationEmailRecipientPort } from "@/modules/notifications/application/ports/email-recipient.port";

/** Identity-owned adapter: exposes only the address needed for an approved notification delivery. */
export class PrismaNotificationEmailRecipient implements NotificationEmailRecipientPort {
  async findEmailAddress(userId: number): Promise<string | null> {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, isVerified: true } });
    return user?.isVerified ? user.email : null;
  }
}
