import {
  AmbiguousParticipantError,
  InvalidAppointmentParticipantError,
  ParticipantRequiredError,
} from "./appointment-errors";

export interface ParticipantProps {
  clientProfileId?: number | null;
  guestId?: number | null;
}

export class AppointmentParticipant {
  private readonly _clientProfileId: number | null;
  private readonly _guestId: number | null;

  private constructor(clientProfileId: number | null, guestId: number | null) {
    this._clientProfileId = clientProfileId;
    this._guestId = guestId;
  }

  static fromClient(clientProfileId: number): AppointmentParticipant {
    if (!Number.isInteger(clientProfileId) || clientProfileId <= 0) {
      throw new InvalidAppointmentParticipantError("clientProfileId debe ser un entero positivo.");
    }
    return new AppointmentParticipant(clientProfileId, null);
  }

  static fromGuest(guestId: number): AppointmentParticipant {
    if (!Number.isInteger(guestId) || guestId <= 0) {
      throw new InvalidAppointmentParticipantError("guestId debe ser un entero positivo.");
    }
    return new AppointmentParticipant(null, guestId);
  }

  static create(props: ParticipantProps): AppointmentParticipant {
    const hasClient = props.clientProfileId !== undefined && props.clientProfileId !== null;
    const hasGuest = props.guestId !== undefined && props.guestId !== null;

    if (hasClient && hasGuest) {
      throw new AmbiguousParticipantError();
    }

    if (!hasClient && !hasGuest) {
      throw new ParticipantRequiredError();
    }

    if (hasClient) {
      return AppointmentParticipant.fromClient(props.clientProfileId!);
    }

    return AppointmentParticipant.fromGuest(props.guestId!);
  }

  isClient(): boolean {
    return this._clientProfileId !== null;
  }

  isGuest(): boolean {
    return this._guestId !== null;
  }

  get clientProfileId(): number | null {
    return this._clientProfileId;
  }

  get guestId(): number | null {
    return this._guestId;
  }
}

