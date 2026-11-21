"use strict";
/// ARCHIVO: src/modules/catalog/domain/offer/service-offer.entity.ts
/// Entidad de dominio de la oferta clínica reservable (D3).
///
/// Una oferta pertenece estrictamente a una afiliación profesional–tenant
/// (`ProfessionalTenantAffiliation`) y sus términos comerciales nunca se heredan entre clínicas.
Object.defineProperty(exports, "__esModule", { value: true });
exports.ServiceOffer = exports.OFFER_MAX_DURATION_MIN = exports.OFFER_SLOT_MINUTES = void 0;
const catalog_errors_1 = require("../catalog-errors");
/// Duración mínima reservable; las ofertas se alinean a la malla de agenda de 15 minutos.
exports.OFFER_SLOT_MINUTES = 15;
/// Duración máxima aceptada por el contrato HTTP vigente (8 horas).
exports.OFFER_MAX_DURATION_MIN = 480;
class ServiceOffer {
    constructor(props) {
        this.props = props;
    }
    /// Hidrata la entidad desde persistencia (no valida términos; confía en la fila almacenada).
    static fromPersistence(props) {
        return new ServiceOffer(props);
    }
    /// Valida los invariantes de duración y precio compartidos por crear y actualizar.
    static assertTerms(input) {
        ServiceOffer.assertDuration(input.durationMin);
        ServiceOffer.assertPrice(input.price);
    }
    static assertDuration(durationMin) {
        if (!Number.isInteger(durationMin) || durationMin <= 0) {
            throw new catalog_errors_1.InvalidServiceOfferDataError("La duración debe ser mayor a 0");
        }
        if (durationMin % exports.OFFER_SLOT_MINUTES !== 0) {
            throw new catalog_errors_1.InvalidServiceOfferDataError("La duración debe ser múltiplo de 15 minutos");
        }
    }
    static assertPrice(price) {
        const value = Number(price);
        if (!Number.isFinite(value) || value <= 0) {
            throw new catalog_errors_1.InvalidServiceOfferDataError("El precio debe ser mayor a 0");
        }
    }
    /// D7: normaliza un monto de entrada (string o número) al string decimal canónico con
    /// exactamente dos posiciones (ej. `150.00`). Rechaza más de dos decimales sin redondear
    /// ni truncar silenciosamente, y exige estrictamente `price > 0`.
    static normalizePrice(price) {
        const raw = (typeof price === "number" ? String(price) : price).trim();
        if (!/^\d+(\.\d+)?$/.test(raw)) {
            throw new catalog_errors_1.InvalidServiceOfferDataError("El precio debe ser un monto positivo en MXN con hasta 2 decimales");
        }
        const [, decimals = ""] = raw.split(".");
        if (decimals.length > 2) {
            throw new catalog_errors_1.InvalidServiceOfferDataError("El precio no puede tener más de 2 decimales");
        }
        const value = Number(raw);
        if (!Number.isFinite(value) || value <= 0) {
            throw new catalog_errors_1.InvalidServiceOfferDataError("El precio debe ser mayor a 0");
        }
        return ServiceOffer.formatPrice(raw);
    }
    /// Formatea un monto decimal a string con exactamente dos posiciones, sin aritmética de
    /// punto flotante para preservar la precisión exacta de las columnas `Decimal(10, 2)` (D7).
    static formatPrice(price) {
        const [integerPart, decimalPart = ""] = price.split(".");
        return `${integerPart}.${(decimalPart + "00").slice(0, 2)}`;
    }
    get id() {
        return this.props.id;
    }
    get name() {
        return this.props.name;
    }
    get description() {
        return this.props.description;
    }
    get durationMin() {
        return this.props.durationMin;
    }
    get price() {
        return this.props.price;
    }
    get isActive() {
        return this.props.isActive;
    }
    get profileId() {
        return this.props.profileId;
    }
    get affiliationId() {
        return this.props.affiliationId;
    }
    get specialtyId() {
        return this.props.specialtyId;
    }
    get specialty() {
        return this.props.specialty ?? null;
    }
    get createdAt() {
        return this.props.createdAt;
    }
    get updatedAt() {
        return this.props.updatedAt;
    }
    /// Determina si los términos contractuales entrantes difieren de los actuales (D5).
    /// Sólo los cambios efectivos disparan el bloqueo por citas existentes.
    termsDiffer(next) {
        if (next.durationMin !== undefined &&
            next.durationMin !== this.props.durationMin) {
            return true;
        }
        if (next.price !== undefined && Number(next.price) !== Number(this.props.price)) {
            return true;
        }
        if (next.specialtyId !== undefined &&
            next.specialtyId !== this.props.specialtyId) {
            return true;
        }
        return false;
    }
    toSnapshot() {
        return { ...this.props };
    }
}
exports.ServiceOffer = ServiceOffer;
