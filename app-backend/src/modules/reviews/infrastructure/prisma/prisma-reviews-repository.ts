import prisma from "@/shared/database/prisma";
import { AppError } from "@/shared/errors/AppError";
import type { Prisma } from "@prisma/client";
import {digestModerationComment} from "@/shared/security/review-moderation-audit";
import {REVIEW_COMMENT_AUDIT_RETENTION_DAYS} from "../../review-moderation-retention-policy";

export class PrismaReviewsRepository {
  async createWithEvent(input: {
    appointmentId: number; professionalProfileId: number; tenantIdSnapshot: number | null;
    clientUserId: number; rating: number; comment?: string;
    notify: (tx: Prisma.TransactionClient) => Promise<unknown>;
  }) {
    return prisma.$transaction(async tx => {
      const review = await tx.review.create({data: {
        appointmentId: input.appointmentId, professionalProfileId: input.professionalProfileId,
        tenantIdSnapshot: input.tenantIdSnapshot, clientUserId: input.clientUserId,
        rating: input.rating, comment: input.comment, publicationState: "PUBLISHED",
      }});
      await tx.reviewOutboxEvent.create({data: {
        reviewId: review.id, tenantIdSnapshot: review.tenantIdSnapshot, aggregateVersion: review.aggregateVersion, eventType: "ReviewStateChanged",
        professionalProfileId: input.professionalProfileId, publicationState: "PUBLISHED", effectiveRating: input.rating,
      }});
      await input.notify(tx);
      return review;
    });
  }

  async listPublic(professionalProfileId: number, tenantId: number) {
    return prisma.review.findMany({where: {professionalProfileId, tenantIdSnapshot: tenantId, publicationState: "PUBLISHED"},
      select: {rating: true, comment: true, createdAt: true}, orderBy: {createdAt: "desc"}});
  }
  async byAppointment(appointmentId: number) {
    return prisma.review.findUnique({where: {appointmentId}, select: {id: true, appointmentId: true, rating: true, comment: true, createdAt: true, updatedAt: true}});
  }
  async byAppointments(appointmentIds: number[]) {
    if (!appointmentIds.length) return [];
    return prisma.review.findMany({where: {appointmentId: {in: appointmentIds}}, select: {id: true, appointmentId: true, rating: true, comment: true, createdAt: true, updatedAt: true}});
  }

  async moderate(input: {reviewId: number; actorUserId: number; action: "CORRECT" | "TAKEDOWN" | "RESTORE"; reasonCode: string; reasonText?: string; rating?: number; comment?: string | null}) {
    if (!input.reasonCode.trim()) throw new AppError("El motivo es obligatorio.", 400);
    const actor = await prisma.user.findUnique({where: {id: input.actorUserId}, select: {role: true}});
    if (actor?.role !== "ADMIN") throw new AppError("No autorizado para moderar reseñas.", 403);
    return prisma.$transaction(async tx => {
      const [row] = await tx.$queryRaw<Array<{id:number; aggregateVersion:number; rating:number; publicationState:string; professionalProfileId:number|null; tenantIdSnapshot:number|null; comment:string|null}>>`
        SELECT "id", "aggregateVersion", "rating", "publicationState", "professionalProfileId", "tenantIdSnapshot", "comment" FROM "Review" WHERE "id"=${input.reviewId} FOR UPDATE`;
      if (!row || row.professionalProfileId === null) throw new AppError("Reseña no encontrada o sin perfil verificable.", 404);
      if (input.action === "CORRECT" && input.rating === undefined && input.comment === undefined) throw new AppError("Indica rating o comentario corregido.", 400);
      const nextRating = input.rating ?? row.rating;
      const nextState = input.action === "TAKEDOWN" ? "TAKEN_DOWN" : input.action === "RESTORE" ? "PUBLISHED" : row.publicationState;
      const nextComment = input.comment === undefined ? row.comment : input.comment;
      const changedFields: string[] = [];
      if (nextRating !== row.rating) changedFields.push("rating");
      if (nextComment !== row.comment) changedFields.push("comment");
      if (nextState !== row.publicationState) changedFields.push("publicationState");
      const commentChanged = changedFields.includes("comment");
      const previousCommentDigest = commentChanged ? digestModerationComment(row.comment) : null;
      const newCommentDigest = commentChanged ? digestModerationComment(nextComment) : null;
      const commentEvidenceExpiresAt = commentChanged
        ? new Date(Date.now() + REVIEW_COMMENT_AUDIT_RETENTION_DAYS * 24 * 60 * 60 * 1000)
        : null;
      const updated = await tx.review.update({where: {id: row.id}, data: {rating: nextRating, comment: nextComment, publicationState: nextState, aggregateVersion: {increment: 1}}});
      await tx.$executeRaw`
        INSERT INTO "ReviewModerationAudit" (
          "reviewId", "actorUserId", "action", "reasonCode", "reasonText", "changedFields",
          "previousRating", "newRating", "previousCommentDigest", "newCommentDigest",
          "commentDigestKeyVersion", "commentEvidenceExpiresAt", "previousState", "newState"
        ) VALUES (
          ${row.id}, ${input.actorUserId}, ${input.action}, ${input.reasonCode.trim()},
          ${input.reasonText?.trim() || null}, ${changedFields}::text[],
          ${changedFields.includes("rating") ? row.rating : null},
          ${changedFields.includes("rating") ? nextRating : null},
          ${previousCommentDigest?.digest ?? null}, ${newCommentDigest?.digest ?? null},
          ${previousCommentDigest?.keyVersion ?? newCommentDigest?.keyVersion ?? null},
          ${commentEvidenceExpiresAt}, ${row.publicationState}, ${nextState}
        )`;
      await tx.reviewOutboxEvent.create({data: {reviewId: row.id, tenantIdSnapshot: row.tenantIdSnapshot, aggregateVersion: updated.aggregateVersion, eventType: "ReviewStateChanged", professionalProfileId: row.professionalProfileId, publicationState: nextState, effectiveRating: nextState === "PUBLISHED" ? nextRating : null}});
      return updated;
    });
  }
}
