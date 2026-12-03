import {beforeEach, describe, expect, it, vi} from "vitest";

const prismaMock = vi.hoisted(() => {
  const tx: any = {
    $queryRaw: vi.fn(),
    $executeRaw: vi.fn(),
    review: {update: vi.fn()},
    reviewModerationAudit: {updateMany: vi.fn()},
    reviewOutboxEvent: {create: vi.fn()},
  };
  return {
    tx,
    user: {findUnique: vi.fn()},
    $queryRaw: vi.fn(),
    $transaction: vi.fn((fn: (client: any) => unknown) => fn(tx)),
  };
});

vi.mock("@/shared/database/prisma", () => ({default: prismaMock}));

import {PrismaReviewsRepository} from "@/modules/reviews/infrastructure/prisma/prisma-reviews-repository";
import {digestModerationComment} from "@/shared/security/review-moderation-audit";
import {PrismaReviewModerationAuditRetention} from "@/modules/reviews/infrastructure/prisma/prisma-review-moderation-audit-retention";

describe("moderación de Review", () => {
  const repository = new PrismaReviewsRepository();

  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.user.findUnique.mockResolvedValue({role: "ADMIN"});
    prismaMock.tx.$queryRaw.mockResolvedValue([{id: 7, aggregateVersion: 1, rating: 4, publicationState: "PUBLISHED", professionalProfileId: 12, comment: "Comentario anterior"}]);
    prismaMock.tx.review.update.mockImplementation(async ({data}: any) => ({id: 7, aggregateVersion: 2, ...data}));
  });

  it("distingue null (borrar) de undefined (no cambiar) y guarda evidencia mínima de campos editados", async () => {
    await repository.moderate({reviewId: 7, actorUserId: 1, action: "CORRECT", reasonCode: "PRIVACY", comment: null});
    const clearUpdate = prismaMock.tx.review.update.mock.calls[0][0].data;
    expect(clearUpdate.comment).toBeNull();
    const auditSql = prismaMock.tx.$executeRaw.mock.calls[0];
    expect(auditSql).toContain(digestModerationComment("Comentario anterior").digest);
    expect(auditSql).toContain(null);
    expect(auditSql.some((value: unknown) => value instanceof Date)).toBe(true);
    expect(auditSql[0].join("")).not.toContain('"previousComment"');
    expect(auditSql[0].join("")).toContain("previousCommentDigest");

    await repository.moderate({reviewId: 7, actorUserId: 1, action: "CORRECT", reasonCode: "RATING", rating: 5, comment: undefined});
    const noCommentUpdate = prismaMock.tx.review.update.mock.calls[1][0].data;
    expect(noCommentUpdate.comment).toBe("Comentario anterior");
    const ratingAuditSql = prismaMock.tx.$executeRaw.mock.calls[1];
    expect(ratingAuditSql).not.toContain(digestModerationComment("Comentario anterior").digest);
    expect(ratingAuditSql[0].join("")).toContain("changedFields");
  });

  it("purga digests vencidos dentro del contexto RLS de retención", async () => {
    prismaMock.$queryRaw.mockResolvedValueOnce([{purged: 2}]);
    const purged = await new PrismaReviewModerationAuditRetention().purgeExpiredCommentEvidence();
    expect(purged).toBe(2);
    expect(prismaMock.$queryRaw).toHaveBeenCalledTimes(1);
    expect(prismaMock.$queryRaw.mock.calls[0][0].join("")).toContain("purge_expired_review_comment_digests");
  });
});
