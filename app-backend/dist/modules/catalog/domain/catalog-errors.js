"use strict";
/// ARCHIVO: src/modules/catalog/domain/catalog-errors.ts
/// Errores de dominio para el contexto de Catalog (Taxonomía, Elegibilidad y Ofertas).
Object.defineProperty(exports, "__esModule", { value: true });
exports.ServiceHasPendingAppointmentsError = exports.ServiceImmutableTermsWithAppointmentsError = exports.InvalidServiceOfferDataError = exports.ServiceOfferNameAlreadyExistsError = exports.ServiceOfferNotFoundError = exports.UnauthorizedAffiliationActionError = exports.ProfessionalProfileNotFoundError = exports.InvalidSpecialtyTransitionError = exports.InvalidSpecialtyStatusError = exports.MaxPendingSpecialtiesExceededError = exports.ProfessionalSpecialtyAlreadyExistsError = exports.ProfessionalSpecialtyNotFoundError = exports.UnauthorizedSpecialtyOperationError = exports.InvalidSpecialtyDataError = exports.SpecialtyInactiveError = exports.DuplicateSpecialtyError = exports.SpecialtyNotFoundError = exports.CatalogDomainError = void 0;
class CatalogDomainError extends Error {
    constructor(message) {
        super(message);
        this.name = this.constructor.name;
        Object.setPrototypeOf(this, new.target.prototype);
    }
}
exports.CatalogDomainError = CatalogDomainError;
class SpecialtyNotFoundError extends CatalogDomainError {
    constructor(message = "Especialidad no encontrada") {
        super(message);
    }
}
exports.SpecialtyNotFoundError = SpecialtyNotFoundError;
class DuplicateSpecialtyError extends CatalogDomainError {
    constructor(message = "La especialidad ya existe") {
        super(message);
    }
}
exports.DuplicateSpecialtyError = DuplicateSpecialtyError;
class SpecialtyInactiveError extends CatalogDomainError {
    constructor(message = "La especialidad no existe o está desactivada") {
        super(message);
    }
}
exports.SpecialtyInactiveError = SpecialtyInactiveError;
class InvalidSpecialtyDataError extends CatalogDomainError {
    constructor(message = "Datos de especialidad inválidos") {
        super(message);
    }
}
exports.InvalidSpecialtyDataError = InvalidSpecialtyDataError;
class UnauthorizedSpecialtyOperationError extends CatalogDomainError {
    constructor(message = "Operación no autorizada sobre el catálogo de especialidades") {
        super(message);
    }
}
exports.UnauthorizedSpecialtyOperationError = UnauthorizedSpecialtyOperationError;
class ProfessionalSpecialtyNotFoundError extends CatalogDomainError {
    constructor(message = "La especialidad no está asignada al profesional") {
        super(message);
    }
}
exports.ProfessionalSpecialtyNotFoundError = ProfessionalSpecialtyNotFoundError;
class ProfessionalSpecialtyAlreadyExistsError extends CatalogDomainError {
    constructor(message = "El profesional ya solicitó esta especialidad") {
        super(message);
    }
}
exports.ProfessionalSpecialtyAlreadyExistsError = ProfessionalSpecialtyAlreadyExistsError;
class MaxPendingSpecialtiesExceededError extends CatalogDomainError {
    constructor(message = "No puedes solicitar más de 2 especialidades pendientes") {
        super(message);
    }
}
exports.MaxPendingSpecialtiesExceededError = MaxPendingSpecialtiesExceededError;
class InvalidSpecialtyStatusError extends CatalogDomainError {
    constructor(message = "Estado de especialidad inválido") {
        super(message);
    }
}
exports.InvalidSpecialtyStatusError = InvalidSpecialtyStatusError;
class InvalidSpecialtyTransitionError extends CatalogDomainError {
    constructor(message = "Transición de estado de especialidad no permitida") {
        super(message);
    }
}
exports.InvalidSpecialtyTransitionError = InvalidSpecialtyTransitionError;
class ProfessionalProfileNotFoundError extends CatalogDomainError {
    constructor(message = "Perfil profesional no encontrado") {
        super(message);
    }
}
exports.ProfessionalProfileNotFoundError = ProfessionalProfileNotFoundError;
/// ─── Ofertas reservables por afiliación (D3, D4, D5, D7) ───────────────────────
/// Operación de escritura denegada por D4: el actor no es el titular autorizado
/// (perfil no aprobado, membresía/afiliación inactiva o especialidad no aprobada).
class UnauthorizedAffiliationActionError extends CatalogDomainError {
    constructor(message = "No autorizado para operar sobre la oferta en este consultorio") {
        super(message);
    }
}
exports.UnauthorizedAffiliationActionError = UnauthorizedAffiliationActionError;
/// La oferta referenciada no existe o no pertenece a la afiliación/tenant del actor.
class ServiceOfferNotFoundError extends CatalogDomainError {
    constructor(message = "Oferta no encontrada") {
        super(message);
    }
}
exports.ServiceOfferNotFoundError = ServiceOfferNotFoundError;
/// Violación del invariante de unicidad `@@unique([affiliationId, name])` (D3).
class ServiceOfferNameAlreadyExistsError extends CatalogDomainError {
    constructor(message = "Ya existe una oferta con ese nombre en este consultorio") {
        super(message);
    }
}
exports.ServiceOfferNameAlreadyExistsError = ServiceOfferNameAlreadyExistsError;
/// Datos de oferta inválidos (duración múltiplo de 15 dentro de rango, precio > 0).
class InvalidServiceOfferDataError extends CatalogDomainError {
    constructor(message = "Datos de la oferta inválidos") {
        super(message);
    }
}
exports.InvalidServiceOfferDataError = InvalidServiceOfferDataError;
/// D5: términos contractuales (`price`, `durationMin`, `specialtyId`) inmutables si la oferta
/// ya tiene cualquier cita asociada (histórica, presente o futura), hasta snapshots de Fase 7.
class ServiceImmutableTermsWithAppointmentsError extends CatalogDomainError {
    constructor(message = "No puedes modificar precio, duración o especialidad de una oferta con citas registradas") {
        super(message);
    }
}
exports.ServiceImmutableTermsWithAppointmentsError = ServiceImmutableTermsWithAppointmentsError;
/// D5: la oferta tiene citas pendientes o confirmadas aún no concluidas (`endDateTime > now`).
class ServiceHasPendingAppointmentsError extends CatalogDomainError {
    constructor(message = "No puedes desactivar una oferta con citas pendientes o en curso") {
        super(message);
    }
}
exports.ServiceHasPendingAppointmentsError = ServiceHasPendingAppointmentsError;
