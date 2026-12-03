"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaBookingHoldSlotLock = void 0;
const professional_profile_row_lock_1 = require("@/shared/database/professional-profile-row-lock");
const service_row_lock_1 = require("@/shared/database/service-row-lock");
/**
 * Adquiere los bloqueos pesimistas compartidos con Scheduling y Appointments:
 * SELECT ... FOR UPDATE sobre ProfessionalProfile y Service.
 */
class PrismaBookingHoldSlotLock {
    async lockSlotForHold(professionalProfileId, serviceId, tx) {
        await (0, professional_profile_row_lock_1.lockProfessionalProfileForUpdate)(professionalProfileId, tx);
        await (0, service_row_lock_1.lockServiceRowForUpdate)(serviceId, tx);
    }
}
exports.PrismaBookingHoldSlotLock = PrismaBookingHoldSlotLock;
