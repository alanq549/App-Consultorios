export interface AppointmentSnapshotInput {
  service: {
    id: number;
    name: string;
    description: string;
    durationMin: number;
    price: string;
    currency: string;
    affiliationId: number;
  };
  professional: { name: string; lastName: string | null };
  tenantId: number;
}

export interface AppointmentSnapshot {
  serviceNameSnapshot: string;
  serviceDescriptionSnapshot: string;
  servicePriceSnapshot: string;
  serviceCurrencySnapshot: string;
  serviceDurationMinSnapshot: number;
  professionalNameSnapshot: string;
  professionalLastNameSnapshot: string | null;
  tenantIdSnapshot: number;
  affiliationIdSnapshot: number;
}

export class IncompleteAppointmentSnapshotError extends Error {
  constructor() {
    super("No se puede reservar sin los datos comerciales y contextuales completos.");
    this.name = "IncompleteAppointmentSnapshotError";
  }
}

export function createAppointmentSnapshot(input: AppointmentSnapshotInput): AppointmentSnapshot {
  const { service, professional, tenantId } = input;
  if (
    !service.name.trim() ||
    typeof service.description !== "string" ||
    !/^\d+\.\d{2}$/.test(service.price) ||
    !service.currency.trim() ||
    !Number.isInteger(service.durationMin) ||
    service.durationMin <= 0 ||
    !professional.name.trim() ||
    !Number.isInteger(tenantId) ||
    !Number.isInteger(service.affiliationId)
  ) {
    throw new IncompleteAppointmentSnapshotError();
  }

  return {
    serviceNameSnapshot: service.name,
    serviceDescriptionSnapshot: service.description,
    servicePriceSnapshot: service.price,
    serviceCurrencySnapshot: service.currency,
    serviceDurationMinSnapshot: service.durationMin,
    professionalNameSnapshot: professional.name,
    professionalLastNameSnapshot: professional.lastName,
    tenantIdSnapshot: tenantId,
    affiliationIdSnapshot: service.affiliationId,
  };
}
