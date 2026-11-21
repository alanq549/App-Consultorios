"use strict";
/// ARCHIVO: src/modules/catalog/domain/professional-specialty.entity.ts
/// Entidad de dominio para la elegibilidad profesional en una especialidad (Catalog).
Object.defineProperty(exports, "__esModule", { value: true });
exports.ProfessionalSpecialty = void 0;
const catalog_errors_1 = require("./catalog-errors");
class ProfessionalSpecialty {
    constructor(props) {
        if (!props.professionalId || props.professionalId <= 0) {
            throw new Error("professionalId inválido");
        }
        if (!props.specialtyId || props.specialtyId <= 0) {
            throw new Error("specialtyId inválido");
        }
        this._professionalId = props.professionalId;
        this._specialtyId = props.specialtyId;
        this._status = props.status;
        this._requestedAt = props.requestedAt ?? new Date();
        this._reviewedAt = props.reviewedAt ?? null;
    }
    static createRequest(professionalId, specialtyId) {
        return new ProfessionalSpecialty({
            professionalId,
            specialtyId,
            status: "PENDING",
            requestedAt: new Date(),
            reviewedAt: null,
        });
    }
    get professionalId() {
        return this._professionalId;
    }
    get specialtyId() {
        return this._specialtyId;
    }
    get status() {
        return this._status;
    }
    get requestedAt() {
        return this._requestedAt;
    }
    get reviewedAt() {
        return this._reviewedAt;
    }
    isPending() {
        return this._status === "PENDING";
    }
    isApproved() {
        return this._status === "APPROVED";
    }
    isRejected() {
        return this._status === "REJECTED";
    }
    approve(now = new Date()) {
        this._status = "APPROVED";
        this._reviewedAt = now;
    }
    reject(now = new Date()) {
        this._status = "REJECTED";
        this._reviewedAt = now;
    }
    transitionTo(targetStatus, now = new Date()) {
        if (this._status === "REJECTED") {
            throw new catalog_errors_1.InvalidSpecialtyTransitionError("No se puede modificar una especialidad en estado terminal REJECTED");
        }
        if (this._status === targetStatus) {
            // Idempotente: ya tiene ese estado
            return;
        }
        if (targetStatus === "APPROVED") {
            this.approve(now);
        }
        else if (targetStatus === "REJECTED") {
            this.reject(now);
        }
        else {
            throw new catalog_errors_1.InvalidSpecialtyTransitionError(`Transición no permitida de ${this._status} a ${targetStatus}`);
        }
    }
    toJSON() {
        return {
            professionalId: this._professionalId,
            specialtyId: this._specialtyId,
            status: this._status,
            requestedAt: this._requestedAt,
            reviewedAt: this._reviewedAt,
        };
    }
}
exports.ProfessionalSpecialty = ProfessionalSpecialty;
