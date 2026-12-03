import prisma from "@/shared/database/prisma";
import type {PrismaClient} from "@prisma/client";
import {REVIEW_COMMENT_AUDIT_RETENTION_DAYS} from "../../review-moderation-retention-policy";

export class PrismaReviewModerationAuditRetention {
  constructor(private readonly client: PrismaClient = prisma) {}

  async purgeExpiredCommentEvidence(): Promise<number> {
    const [result] = await this.client.$queryRaw<Array<{purged: number}>>`
      SELECT public.purge_expired_review_comment_digests() AS purged`;
    return Number(result.purged);
  }

  static retentionDays(): number { return REVIEW_COMMENT_AUDIT_RETENTION_DAYS; }
}
