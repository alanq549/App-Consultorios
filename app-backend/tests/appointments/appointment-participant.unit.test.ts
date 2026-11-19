import { describe, expect, it } from "vitest";
import { AppointmentParticipant } from "@/modules/appointments/domain/appointment-participant";
import {
  AmbiguousParticipantError,
  InvalidAppointmentParticipantError,
  ParticipantRequiredError,
} from "@/modules/appointments/domain/appointment-errors";

describe("AppointmentParticipant Domain Value Object (D0-1)", () => {
  it("crea un participante de tipo cliente válido", () => {
    const participant = AppointmentParticipant.fromClient(10);
    expect(participant.isClient()).toBe(true);
    expect(participant.isGuest()).toBe(false);
    expect(participant.clientProfileId).toBe(10);
    expect(participant.guestId).toBeNull();
  });

  it("crea un participante de tipo guest válido", () => {
    const participant = AppointmentParticipant.fromGuest(25);
    expect(participant.isGuest()).toBe(true);
    expect(participant.isClient()).toBe(false);
    expect(participant.guestId).toBe(25);
    expect(participant.clientProfileId).toBeNull();
  });

  it("permite la creación mediante AppointmentParticipant.create con sólo cliente", () => {
    const participant = AppointmentParticipant.create({ clientProfileId: 5 });
    expect(participant.isClient()).toBe(true);
    expect(participant.clientProfileId).toBe(5);
    expect(participant.guestId).toBeNull();
  });

  it("permite la creación mediante AppointmentParticipant.create con sólo guest", () => {
    const participant = AppointmentParticipant.create({ guestId: 8 });
    expect(participant.isGuest()).toBe(true);
    expect(participant.guestId).toBe(8);
    expect(participant.clientProfileId).toBeNull();
  });

  it("rechaza la creación si ambos participantes son provistos (regla XOR)", () => {
    expect(() =>
      AppointmentParticipant.create({ clientProfileId: 1, guestId: 2 }),
    ).toThrow(AmbiguousParticipantError);
  });

  it("rechaza la creación si ningún participante es provisto (regla XOR)", () => {
    expect(() =>
      AppointmentParticipant.create({ clientProfileId: null, guestId: null }),
    ).toThrow(ParticipantRequiredError);

    expect(() =>
      AppointmentParticipant.create({}),
    ).toThrow(ParticipantRequiredError);
  });

  it("rechaza identificadores inválidos (no enteros o menores o iguales a cero)", () => {
    expect(() => AppointmentParticipant.fromClient(0)).toThrow(
      InvalidAppointmentParticipantError,
    );
    expect(() => AppointmentParticipant.fromClient(-1)).toThrow(
      InvalidAppointmentParticipantError,
    );
    expect(() => AppointmentParticipant.fromClient(3.14)).toThrow(
      InvalidAppointmentParticipantError,
    );
    expect(() => AppointmentParticipant.fromGuest(0)).toThrow(
      InvalidAppointmentParticipantError,
    );
    expect(() => AppointmentParticipant.fromGuest(-5)).toThrow(
      InvalidAppointmentParticipantError,
    );
  });
});

