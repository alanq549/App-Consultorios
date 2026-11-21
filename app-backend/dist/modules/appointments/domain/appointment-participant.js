"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AppointmentParticipant = void 0;
const appointment_errors_1 = require("./appointment-errors");
class AppointmentParticipant {
    constructor(clientProfileId, guestId) {
        this._clientProfileId = clientProfileId;
        this._guestId = guestId;
    }
    static fromClient(clientProfileId) {
        if (!Number.isInteger(clientProfileId) || clientProfileId <= 0) {
            throw new appointment_errors_1.InvalidAppointmentParticipantError("clientProfileId debe ser un entero positivo.");
        }
        return new AppointmentParticipant(clientProfileId, null);
    }
    static fromGuest(guestId) {
        if (!Number.isInteger(guestId) || guestId <= 0) {
            throw new appointment_errors_1.InvalidAppointmentParticipantError("guestId debe ser un entero positivo.");
        }
        return new AppointmentParticipant(null, guestId);
    }
    static create(props) {
        const hasClient = props.clientProfileId !== undefined && props.clientProfileId !== null;
        const hasGuest = props.guestId !== undefined && props.guestId !== null;
        if (hasClient && hasGuest) {
            throw new appointment_errors_1.AmbiguousParticipantError();
        }
        if (!hasClient && !hasGuest) {
            throw new appointment_errors_1.ParticipantRequiredError();
        }
        if (hasClient) {
            return AppointmentParticipant.fromClient(props.clientProfileId);
        }
        return AppointmentParticipant.fromGuest(props.guestId);
    }
    isClient() {
        return this._clientProfileId !== null;
    }
    isGuest() {
        return this._guestId !== null;
    }
    get clientProfileId() {
        return this._clientProfileId;
    }
    get guestId() {
        return this._guestId;
    }
}
exports.AppointmentParticipant = AppointmentParticipant;
