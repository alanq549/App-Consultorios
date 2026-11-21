"use strict";
/// ARCHIVO: src/modules/profiles/affiliations/http/tenant-affiliations.controller.ts
/// Controlador HTTP para operaciones de afiliación gestionadas por el OWNER del consultorio.
Object.defineProperty(exports, "__esModule", { value: true });
exports.TenantAffiliationsController = void 0;
const list_tenant_affiliations_use_case_1 = require("../application/use-cases/list-tenant-affiliations.use-case");
const get_tenant_affiliation_use_case_1 = require("../application/use-cases/get-tenant-affiliation.use-case");
const review_affiliation_revision_use_case_1 = require("../application/use-cases/review-affiliation-revision.use-case");
const suspend_affiliation_use_case_1 = require("../application/use-cases/suspend-affiliation.use-case");
const reactivate_affiliation_use_case_1 = require("../application/use-cases/reactivate-affiliation.use-case");
const owner_withdraw_affiliation_use_case_1 = require("../application/use-cases/owner-withdraw-affiliation.use-case");
const prisma_active_membership_checker_1 = require("../infrastructure/prisma/prisma-active-membership-checker");
const prisma_affiliation_unit_of_work_1 = require("../infrastructure/prisma/prisma-affiliation-unit-of-work");
const affiliation_error_mapper_1 = require("./affiliation-error-mapper");
const tenancy_dto_1 = require("../../../../src/modules/tenancy/http/tenancy.dto");
const membershipChecker = new prisma_active_membership_checker_1.PrismaActiveMembershipChecker();
const unitOfWork = new prisma_affiliation_unit_of_work_1.PrismaAffiliationUnitOfWork();
const listTenantAffiliationsUseCase = new list_tenant_affiliations_use_case_1.ListTenantAffiliationsUseCase(membershipChecker, unitOfWork);
const getTenantAffiliationUseCase = new get_tenant_affiliation_use_case_1.GetTenantAffiliationUseCase(membershipChecker, unitOfWork);
const reviewRevisionUseCase = new review_affiliation_revision_use_case_1.ReviewAffiliationRevisionUseCase(membershipChecker, unitOfWork);
const suspendAffiliationUseCase = new suspend_affiliation_use_case_1.SuspendAffiliationUseCase(membershipChecker, unitOfWork);
const reactivateAffiliationUseCase = new reactivate_affiliation_use_case_1.ReactivateAffiliationUseCase(membershipChecker, unitOfWork);
const ownerWithdrawAffiliationUseCase = new owner_withdraw_affiliation_use_case_1.OwnerWithdrawAffiliationUseCase(membershipChecker, unitOfWork);
function resolveTenantId(req) {
    const headerVal = req.get(tenancy_dto_1.TENANT_SELECTOR_HEADER);
    if (headerVal) {
        return (0, tenancy_dto_1.parseTenantId)(headerVal);
    }
    if (req.query.tenantId && typeof req.query.tenantId === "string") {
        return (0, tenancy_dto_1.parseTenantId)(req.query.tenantId);
    }
    if (req.body?.tenantId) {
        return (0, tenancy_dto_1.parseTenantId)(String(req.body.tenantId));
    }
    return null;
}
class TenantAffiliationsController {
    /**
     * GET /api/tenancy/affiliations
     * Listar afiliaciones del consultorio.
     */
    static async list(req, res, next) {
        if (!req.user) {
            return res.status(401).json({ message: "No autenticado" });
        }
        const tenantId = resolveTenantId(req);
        if (!tenantId) {
            return res.status(400).json({ message: tenancy_dto_1.INVALID_TENANT_SELECTOR_MESSAGE });
        }
        const statusFilter = req.query.status;
        try {
            const result = await listTenantAffiliationsUseCase.execute({
                tenantId,
                actorUserId: req.user.id,
                status: statusFilter,
            });
            return res.status(200).json(result);
        }
        catch (error) {
            return (0, affiliation_error_mapper_1.handleAffiliationError)(error, res, next);
        }
    }
    /**
     * GET /api/tenancy/affiliations/:affiliationId
     * Ver detalle completo de una afiliación (revisiones y auditoría).
     */
    static async getById(req, res, next) {
        if (!req.user) {
            return res.status(401).json({ message: "No autenticado" });
        }
        const tenantId = resolveTenantId(req);
        if (!tenantId) {
            return res.status(400).json({ message: tenancy_dto_1.INVALID_TENANT_SELECTOR_MESSAGE });
        }
        const affiliationId = Number(req.params.affiliationId);
        try {
            const result = await getTenantAffiliationUseCase.execute({
                tenantId,
                affiliationId,
                actorUserId: req.user.id,
            });
            return res.status(200).json(result);
        }
        catch (error) {
            return (0, affiliation_error_mapper_1.handleAffiliationError)(error, res, next);
        }
    }
    /**
     * POST /api/tenancy/affiliations/:affiliationId/revisions/:revisionId/review
     * Evaluar (aprobar o rechazar) una revisión de contenido.
     */
    static async reviewRevision(req, res, next) {
        if (!req.user) {
            return res.status(401).json({ message: "No autenticado" });
        }
        const tenantId = resolveTenantId(req);
        if (!tenantId) {
            return res.status(400).json({ message: tenancy_dto_1.INVALID_TENANT_SELECTOR_MESSAGE });
        }
        const affiliationId = Number(req.params.affiliationId);
        const revisionId = Number(req.params.revisionId);
        const { decision, reason } = req.body;
        if (decision !== "APPROVE" && decision !== "REJECT") {
            return res.status(400).json({
                message: "decision debe ser 'APPROVE' o 'REJECT'",
            });
        }
        try {
            const result = await reviewRevisionUseCase.execute({
                tenantId,
                affiliationId,
                revisionId,
                reviewerUserId: req.user.id,
                decision,
                reason,
            });
            return res.status(200).json(result);
        }
        catch (error) {
            return (0, affiliation_error_mapper_1.handleAffiliationError)(error, res, next);
        }
    }
    /**
     * POST /api/tenancy/affiliations/:affiliationId/suspend
     * Suspender una afiliación activa (requiere motivo).
     */
    static async suspend(req, res, next) {
        if (!req.user) {
            return res.status(401).json({ message: "No autenticado" });
        }
        const tenantId = resolveTenantId(req);
        if (!tenantId) {
            return res.status(400).json({ message: tenancy_dto_1.INVALID_TENANT_SELECTOR_MESSAGE });
        }
        const affiliationId = Number(req.params.affiliationId);
        const { reason } = req.body;
        try {
            const result = await suspendAffiliationUseCase.execute({
                tenantId,
                affiliationId,
                actorUserId: req.user.id,
                reason,
            });
            return res.status(200).json(result);
        }
        catch (error) {
            return (0, affiliation_error_mapper_1.handleAffiliationError)(error, res, next);
        }
    }
    /**
     * POST /api/tenancy/affiliations/:affiliationId/reactivate
     * Reactivar una afiliación suspendida.
     */
    static async reactivate(req, res, next) {
        if (!req.user) {
            return res.status(401).json({ message: "No autenticado" });
        }
        const tenantId = resolveTenantId(req);
        if (!tenantId) {
            return res.status(400).json({ message: tenancy_dto_1.INVALID_TENANT_SELECTOR_MESSAGE });
        }
        const affiliationId = Number(req.params.affiliationId);
        const { reason } = req.body;
        try {
            const result = await reactivateAffiliationUseCase.execute({
                tenantId,
                affiliationId,
                actorUserId: req.user.id,
                reason,
            });
            return res.status(200).json(result);
        }
        catch (error) {
            return (0, affiliation_error_mapper_1.handleAffiliationError)(error, res, next);
        }
    }
    /**
     * POST /api/tenancy/affiliations/:affiliationId/withdraw
     * Retiro administrativo de una afiliación por parte del OWNER (requiere motivo).
     */
    static async withdraw(req, res, next) {
        if (!req.user) {
            return res.status(401).json({ message: "No autenticado" });
        }
        const tenantId = resolveTenantId(req);
        if (!tenantId) {
            return res.status(400).json({ message: tenancy_dto_1.INVALID_TENANT_SELECTOR_MESSAGE });
        }
        const affiliationId = Number(req.params.affiliationId);
        const { reason } = req.body;
        try {
            const result = await ownerWithdrawAffiliationUseCase.execute({
                tenantId,
                affiliationId,
                actorUserId: req.user.id,
                reason,
            });
            return res.status(200).json(result);
        }
        catch (error) {
            return (0, affiliation_error_mapper_1.handleAffiliationError)(error, res, next);
        }
    }
}
exports.TenantAffiliationsController = TenantAffiliationsController;
