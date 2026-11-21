"use strict";
/// ARCHIVO: src/modules/profiles/affiliations/application/use-cases/create-audit-hold.use-case.ts
/// Caso de uso: Crear una retención de auditoría (Audit Hold) que suspende la purga física
/// de eventos de auditoría de una afiliación.
///
/// Reglas aplicadas:
/// - El actor se obtiene del contexto autenticado (`actorUserId`), nunca de un campo libre del cliente.
/// - El alcance debe ser válido: un evento específico exige declarar su afiliación.
/// - Las referencias deben existir dentro del tenant y ser consistentes entre sí
///   (`tenantId == affiliation.tenantId == event.tenantId` y `event.affiliationId == hold.affiliationId`).
///   Estas invariantes cruzan tablas y no pueden expresarse con `CHECK`, por lo que se validan aquí.
/// - Se permite más de una retención sobre el mismo alcance.
Object.defineProperty(exports, "__esModule", { value: true });
exports.CreateAuditHoldUseCase = void 0;
const affiliation_errors_1 = require("../../domain/affiliation-errors");
const audit_hold_scope_1 = require("../../domain/audit-hold-scope");
class CreateAuditHoldUseCase {
    constructor(membershipChecker, tenantChecker, affiliations, audit, auditHolds) {
        this.membershipChecker = membershipChecker;
        this.tenantChecker = tenantChecker;
        this.affiliations = affiliations;
        this.audit = audit;
        this.auditHolds = auditHolds;
    }
    async execute(input) {
        // 1. Autorización: sólo un OWNER activo del tenant puede retener su auditoría.
        const membership = await this.membershipChecker.getActiveMembership(input.actorUserId, input.tenantId);
        if (!membership || membership.role !== "OWNER") {
            throw new affiliation_errors_1.UnauthorizedAffiliationActionError("CREATE_AUDIT_HOLD");
        }
        // 2. Motivo obligatorio.
        const reason = input.reason?.trim() ?? "";
        if (reason.length === 0) {
            throw new affiliation_errors_1.ReasonRequiredError();
        }
        // 3. Alcance válido.
        const scope = (0, audit_hold_scope_1.resolveAuditHoldScope)(input.affiliationId, input.auditEventId);
        if (!scope) {
            throw new affiliation_errors_1.InvalidAuditHoldScopeError(input.affiliationId, input.auditEventId);
        }
        // 4. Tenant activo.
        const isTenantActive = await this.tenantChecker.isActiveTenant(input.tenantId);
        if (!isTenantActive) {
            throw new affiliation_errors_1.TenantNotActiveError(input.tenantId);
        }
        // 5. Invariantes de referencia: la afiliación existe dentro del tenant.
        if (scope.kind !== "TENANT") {
            const affiliation = await this.affiliations.findById(input.tenantId, scope.affiliationId);
            if (!affiliation) {
                throw new affiliation_errors_1.AffiliationNotFoundError(scope.affiliationId, input.tenantId);
            }
        }
        // 6. Invariantes de referencia: el evento existe en el tenant y pertenece a la afiliación declarada.
        if (scope.kind === "EVENT") {
            const event = await this.audit.findById(input.tenantId, scope.auditEventId);
            if (!event) {
                throw new affiliation_errors_1.AuditEventNotFoundError(scope.auditEventId, input.tenantId);
            }
            if (event.affiliationId !== scope.affiliationId) {
                throw new affiliation_errors_1.AuditHoldScopeMismatchError(scope.auditEventId, scope.affiliationId);
            }
        }
        // 7. Persistencia: el solicitante siempre es el actor autenticado.
        const hold = await this.auditHolds.create({
            tenantId: input.tenantId,
            affiliationId: scope.affiliationId,
            auditEventId: scope.auditEventId,
            reason,
            requestedByUserId: input.actorUserId,
            expiresAt: input.expiresAt,
        });
        return { hold };
    }
}
exports.CreateAuditHoldUseCase = CreateAuditHoldUseCase;
