"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaReviewModerationAuditRetention = void 0;
const prisma_1 = __importDefault(require("../../../../src/shared/database/prisma"));
const review_moderation_retention_policy_1 = require("../../review-moderation-retention-policy");
class PrismaReviewModerationAuditRetention {
    constructor(client = prisma_1.default) {
        this.client = client;
    }
    async purgeExpiredCommentEvidence() {
        const [result] = await this.client.$queryRaw `
      SELECT public.purge_expired_review_comment_digests() AS purged`;
        return Number(result.purged);
    }
    static retentionDays() { return review_moderation_retention_policy_1.REVIEW_COMMENT_AUDIT_RETENTION_DAYS; }
}
exports.PrismaReviewModerationAuditRetention = PrismaReviewModerationAuditRetention;
