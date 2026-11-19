import { describe, expect, it } from "vitest";
import {
  createAppointmentSnapshot,
  IncompleteAppointmentSnapshotError,
} from "@/modules/appointments/domain/appointment-snapshot";

const input = {
  service: {
    id: 1,
    name: "Consulta",
    description: "Primera consulta",
    durationMin: 45,
    price: "250.50",
    currency: "MXN",
    affiliationId: 12,
  },
  professional: { name: "Ana", lastName: "Pérez" },
  tenantId: 7,
};

describe("AppointmentSnapshot", () => {
  it("preserves exact commercial and contextual values", () => {
    expect(createAppointmentSnapshot(input)).toEqual({
      serviceNameSnapshot: "Consulta",
      serviceDescriptionSnapshot: "Primera consulta",
      servicePriceSnapshot: "250.50",
      serviceCurrencySnapshot: "MXN",
      serviceDurationMinSnapshot: 45,
      professionalNameSnapshot: "Ana",
      professionalLastNameSnapshot: "Pérez",
      tenantIdSnapshot: 7,
      affiliationIdSnapshot: 12,
    });
  });

  it("rejects incomplete or noncanonical commercial data", () => {
    expect(() =>
      createAppointmentSnapshot({
        ...input,
        service: { ...input.service, price: "250.5" },
      }),
    ).toThrow(IncompleteAppointmentSnapshotError);
  });
});
