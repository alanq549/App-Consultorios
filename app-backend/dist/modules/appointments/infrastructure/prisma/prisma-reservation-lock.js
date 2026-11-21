"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaReservationLock = void 0;
const professional_profile_row_lock_1 = require("@/shared/database/professional-profile-row-lock");
const service_row_lock_1 = require("@/shared/database/service-row-lock");
/** Required serialization order: ProfessionalProfile, then Catalog Service. */
class PrismaReservationLock {
    async lockForBooking(professionalProfileId, serviceId, tx) {
        await (0, professional_profile_row_lock_1.lockProfessionalProfileForUpdate)(professionalProfileId, tx);
        await (0, service_row_lock_1.lockServiceRowForUpdate)(serviceId, tx);
    }
}
exports.PrismaReservationLock = PrismaReservationLock;
